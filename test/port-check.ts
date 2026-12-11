// Sanity check: run the TS analyzer with the native stockfish binary and
// compare against the Python pipeline (reference/analyze.py) for the same game.
// Usage:
//   PORT_CHECK_PGN=games.pgn PORT_CHECK_USER=<username> [PORT_CHECK_MATCH=<text in the game>] \
//     pnpm dlx tsx test/port-check.ts
//   python reference/analyze.py games.pgn <username> --results any   # the Python side

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { analyzeGame } from "../src/lib/analysis/analyzer";
import type { Engine, EngineEval } from "../src/lib/analysis/engine";

const MATE_SCORE = 10_000;
// Match the app's node budget (types.ts ENGINE_NODES) unless overridden.
const NODES = parseInt(process.env.PORT_CHECK_NODES ?? "80000", 10);

class NativeEngine {
  private proc = spawn("stockfish");
  private rl = createInterface({ input: this.proc.stdout });
  private ready: Promise<void>;
  private lines: ((line: string) => void) | null = null;

  constructor() {
    this.ready = new Promise((res) => {
      this.rl.on("line", (line) => {
        if (line === "readyok") res();
        this.lines?.(line);
      });
    });
    this.proc.stdin.write("uci\nsetoption name Hash value 64\nisready\n");
  }

  async analyse(fen: string): Promise<EngineEval> {
    await this.ready;
    const stm = fen.split(" ")[1] as "w" | "b";
    return new Promise((resolve) => {
      let last: { cp: number | null; mate: number | null; pv: string[] } = {
        cp: null,
        mate: null,
        pv: [],
      };
      this.lines = (line: string) => {
        if (line.startsWith("info ") && line.includes(" score ")) {
          const cp = line.match(/ score cp (-?\d+)/);
          const mate = line.match(/ score mate (-?\d+)/);
          const pv = line.match(/ pv (.+)$/);
          if (cp || mate) {
            last = {
              cp: cp ? parseInt(cp[1], 10) : null,
              mate: mate ? parseInt(mate[1], 10) : null,
              pv: pv ? pv[1].split(" ") : last.pv,
            };
          }
        } else if (line.startsWith("bestmove")) {
          this.lines = null;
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
      };
      this.proc.stdin.write(`position fen ${fen}\ngo nodes ${NODES}\n`);
    });
  }

  terminate() {
    this.proc.kill();
  }
}

async function main() {
  // The parity is approximate: the native stockfish binary is a different
  // build/strength than the WASM lite engine the app ships, so compare
  // blunder sets and tags, not exact centipawn values.
  const pgnPath = process.env.PORT_CHECK_PGN;
  const username = process.env.PORT_CHECK_USER?.toLowerCase();
  if (!pgnPath || !username) throw new Error("set PORT_CHECK_PGN and PORT_CHECK_USER (see the top of this file)");
  const match = process.env.PORT_CHECK_MATCH ?? "";
  const pgnAll = readFileSync(pgnPath, "utf-8");
  const games = pgnAll.split(/\n\n(?=\[Event )/);
  const target = games.find((g) => g.includes(match)) ?? games[0];
  if (!target) throw new Error("target game not found");

  const white = /\[White "(.+)"\]/.exec(target)?.[1] ?? "";
  const color = white.toLowerCase() === username ? ("white" as const) : ("black" as const);
  console.log("user color:", color);

  const engine = new NativeEngine() as unknown as Engine;
  const result = await analyzeGame(
    { id: "test", pgn: target, color, timeControl: "600", url: null },
    engine,
  );
  console.log("moveCount:", result.moveCount);
  for (const b of result.blunders) {
    console.log(
      `move ${b.moveNumber} ${b.playedSan} (best ${b.bestSan}) loss=${b.cpLoss} ` +
        `evals=${b.evalBefore}->${b.evalAfter} clock=${b.clockBefore} spent=${b.timeSpent} ` +
        `phase=${b.phase} sev=${b.severity} tags=${b.tags.join(",")}`,
    );
  }
  (engine as unknown as NativeEngine).terminate();
  process.exit(0);
}

main();
