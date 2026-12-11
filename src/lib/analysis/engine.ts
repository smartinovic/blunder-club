"use client";

// UCI wrapper around the Stockfish WASM worker (single-threaded lite build,
// served from /engine/). One Engine = one Worker = one position at a time.

export type EngineEval = {
  cpWhite: number; // centipawns, White POV (mate folded to +-10000)
  mate: number | null; // +N: White mates in N; -N: Black mates in N
  pv: string[]; // UCI moves
};

export const MATE_SCORE = 10_000;

// A hung WASM position must not stall a whole batch forever. 80k nodes
// normally finishes in well under a second; 30s means the worker is dead.
const ANALYSE_TIMEOUT_MS = 30_000;

// The worker has to load ~7MB of WASM. If that fails or stalls (flaky mobile
// connection, unsupported browser), waiting on readiness must fail rather
// than hang before the per-position timeout is ever armed.
const READY_TIMEOUT_MS = 60_000;

export class Engine {
  private worker: Worker;
  private ready: Promise<void>;
  private resolveReady!: () => void;
  private rejectReady!: (err: Error) => void;
  private readyTimer: ReturnType<typeof setTimeout>;
  private dead = false;
  private current: {
    stm: "w" | "b";
    resolve: (e: EngineEval) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
    last: { cp: number | null; mate: number | null; pv: string[] };
  } | null = null;

  constructor(nodes: number) {
    this.nodes = nodes;
    this.worker = new Worker("/engine/stockfish-18-lite-single.js");
    this.ready = new Promise((res, rej) => {
      this.resolveReady = res;
      this.rejectReady = rej;
    });
    // Nothing awaits `ready` until the first analyse(), so an unhandled
    // rejection here would be noise; the awaiter sees it.
    this.ready.catch(() => {});
    this.readyTimer = setTimeout(
      () => this.fail(new Error("Engine failed to start")),
      READY_TIMEOUT_MS,
    );
    this.worker.onmessage = (e: MessageEvent) => this.onLine(String(e.data));
    this.worker.onerror = () => this.fail(new Error("Engine worker error"));
    this.worker.postMessage("uci");
  }

  private nodes: number;

  /** True once the worker has errored or timed out — recreate the engine. */
  get isDead(): boolean {
    return this.dead;
  }

  private fail(err: Error) {
    this.dead = true;
    clearTimeout(this.readyTimer);
    // Anything already awaiting readiness has to be released, or the batch
    // sits at "game 0/N" forever with no error.
    this.rejectReady(err);
    const job = this.current;
    this.current = null;
    if (job) {
      clearTimeout(job.timer);
      job.reject(err);
    }
    this.worker.terminate();
  }

  private onLine(line: string) {
    if (line === "uciok") {
      this.worker.postMessage("setoption name Hash value 32");
      this.worker.postMessage("isready");
      return;
    }
    if (line === "readyok") {
      clearTimeout(this.readyTimer);
      this.resolveReady();
      return;
    }
    const job = this.current;
    if (!job) return;

    if (line.startsWith("info ") && line.includes(" score ")) {
      const cpMatch = line.match(/ score cp (-?\d+)/);
      const mateMatch = line.match(/ score mate (-?\d+)/);
      const pvMatch = line.match(/ pv (.+)$/);
      if (cpMatch || mateMatch) {
        job.last = {
          cp: cpMatch ? parseInt(cpMatch[1], 10) : null,
          mate: mateMatch ? parseInt(mateMatch[1], 10) : null,
          pv: pvMatch ? pvMatch[1].split(" ") : job.last.pv,
        };
      }
      return;
    }
    if (line.startsWith("bestmove")) {
      const { stm, resolve, timer, last } = job;
      clearTimeout(timer);
      this.current = null;
      const sign = stm === "w" ? 1 : -1;
      let cpWhite: number;
      let mate: number | null = null;
      if (last.mate !== null) {
        mate = sign * last.mate;
        cpWhite = mate > 0 ? MATE_SCORE : -MATE_SCORE;
      } else {
        cpWhite = sign * (last.cp ?? 0);
      }
      resolve({ cpWhite, mate, pv: last.pv });
    }
  }

  async analyse(fen: string): Promise<EngineEval> {
    if (this.dead) throw new Error("Engine is dead");
    await this.ready;
    if (this.current) throw new Error("Engine is busy");
    const stm = fen.split(" ")[1] as "w" | "b";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.fail(new Error(`Engine timed out on ${fen}`)),
        ANALYSE_TIMEOUT_MS,
      );
      this.current = { stm, resolve, reject, timer, last: { cp: null, mate: null, pv: [] } };
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go nodes ${this.nodes}`);
    });
  }

  terminate() {
    this.dead = true;
    clearTimeout(this.readyTimer);
    this.rejectReady(new Error("Engine terminated"));
    if (this.current) {
      clearTimeout(this.current.timer);
      this.current.reject(new Error("Engine terminated"));
      this.current = null;
    }
    this.worker.terminate();
  }
}
