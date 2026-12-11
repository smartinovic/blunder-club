"use client";

// The analysis batch runner: pulls unanalyzed games, fans them out over a
// pool of engine workers, and persists results. Owns the whole lifecycle —
// worker cleanup on any exit path, per-game failure isolation (a bad game is
// skipped, not retried forever), and verified persistence (an unsaved result
// is a failure, not a success).

import { Engine } from "./engine";
import { reportError } from "../report-error";
import { analyzeGame } from "./analyzer";
import {
  ANALYZER_VERSION,
  BLUNDER_CP,
  ENGINE_BUILD,
  ENGINE_NODES,
  type GameForAnalysis,
} from "../types";

export type RunProgress = {
  gamesDone: number;
  gamesTotal: number;
  blundersFound: number;
  gamesFailed: number;
  currentPositions: string;
};

export type RunFailure = { gameId: string; reason: string };

export type RunResult = {
  done: number; // analyzed AND saved
  found: number; // blunders found in saved games
  failures: RunFailure[];
  stopped: boolean;
  // The server rejected this build of the analyzer: the page is running code
  // from before the last deploy and nothing it submits can be saved.
  staleClient: boolean;
};

/** Thrown to abort a run that can never succeed until the page reloads. */
const STALE_CLIENT = "stale_client";

const ANALYZER_META = {
  version: ANALYZER_VERSION,
  engine: ENGINE_BUILD,
  nodes: ENGINE_NODES,
  blunderCp: BLUNDER_CP,
};

async function persistResult(
  gameId: string,
  moveCount: number,
  blunders: unknown[],
): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch("/api/analysis", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        results: [{ gameId, moveCount, blunders }],
        analyzer: ANALYZER_META,
      }),
    });
  } catch (err) {
    reportError("save", err instanceof Error ? err.message : "network error while saving", {
      gameId,
    });
    return "network error while saving";
  }
  if (!res.ok) {
    if (res.status === 400) {
      const body = (await res.json().catch(() => null)) as { code?: string; error?: string } | null;
      if (body?.code === STALE_CLIENT) return STALE_CLIENT;
    }
    return `save failed (HTTP ${res.status})`;
  }
  const data = (await res.json()) as { saved: number; failed?: RunFailure[] };
  if (data.saved !== 1) return data.failed?.[0]?.reason ?? "server rejected the result";
  return null;
}

export async function runAnalysis(opts: {
  timeClasses: string[] | null; // null/empty = all classes
  maxGames?: number; // optional cap (quick-start)
  shouldStop: () => boolean;
  onProgress: (p: RunProgress) => void;
  onBatchSaved?: () => Promise<void> | void;
}): Promise<RunResult> {
  const param = opts.timeClasses?.length ? `&timeClasses=${opts.timeClasses.join(",")}` : "";
  const workerCount = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 2));
  const engines: (Engine | null)[] = Array.from(
    { length: workerCount },
    () => new Engine(ENGINE_NODES),
  );

  // "Keep this tab open" is not enough on a phone that sleeps mid-run. The
  // lock is dropped whenever the tab is hidden (an app switch), so it has to
  // be re-taken when the tab comes back or the rest of the run is unprotected.
  type WakeLock = { release: () => Promise<void> };
  // Held in a box: assigning from inside the closure below would otherwise
  // let the compiler narrow a plain `let` to `null` for the whole function.
  const lock: { current: WakeLock | null } = { current: null };
  const takeWakeLock = async () => {
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      lock.current = ((await nav.wakeLock?.request("screen")) as WakeLock | undefined) ?? null;
    } catch {
      // Unsupported or denied (not a visible tab) — analysis still runs.
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") void takeWakeLock();
  };
  await takeWakeLock();
  document.addEventListener("visibilitychange", onVisible);

  let done = 0;
  let found = 0;
  const failures: RunFailure[] = [];
  const failedIds = new Set<string>();
  let stopped = false;
  let staleClient = false;
  // If the WASM engine cannot start at all, every game would wait out the
  // startup timeout before failing. Give up after a few in a row.
  let consecutiveStartFailures = 0;
  const MAX_START_FAILURES = 3;

  const report = (currentPositions: string, total: number) =>
    opts.onProgress({
      gamesDone: done,
      gamesTotal: total,
      blundersFound: found,
      gamesFailed: failures.length,
      currentPositions,
    });

  // Counted as games are *claimed*, not after they finish: checking
  // done+failures lets every worker start one more past the cap.
  let claimed = 0;
  const capReached = () => opts.maxGames !== undefined && claimed >= opts.maxGames;

  try {
    while (!opts.shouldStop() && !capReached() && !staleClient) {
      const res = await fetch(`/api/games?limit=100${param}`);
      if (!res.ok) {
        failures.push({ gameId: "-", reason: `could not load games (HTTP ${res.status})` });
        break;
      }
      const data = await res.json();
      // Skip games that already failed this run — otherwise a persistently
      // failing game would be re-fetched and retried forever.
      const batch = (data.games as GameForAnalysis[]).filter((g) => !failedIds.has(g.id));
      if (!batch.length) break;

      const selected = opts.timeClasses?.length
        ? opts.timeClasses
        : Object.keys(data.unanalyzedByClass ?? {});
      const remaining = selected.reduce(
        (sum: number, k: string) => sum + (data.unanalyzedByClass?.[k] ?? 0),
        0,
      );
      const total =
        opts.maxGames !== undefined ? Math.min(opts.maxGames, done + remaining) : done + remaining;
      report("", total);

      const queue = [...batch];
      const worker = async (slot: number) => {
        while (!opts.shouldStop() && !capReached() && !staleClient) {
          const game = queue.shift();
          if (!game) break;
          claimed++;
          let engine = engines[slot];
          if (!engine || engine.isDead) {
            engine = new Engine(ENGINE_NODES);
            engines[slot] = engine;
          }
          try {
            const result = await analyzeGame(game, engine, (p, t) =>
              report(`position ${p}/${t}`, total),
            );
            const saveError = await persistResult(game.id, result.moveCount, result.blunders);
            if (saveError === STALE_CLIENT) {
              // Nothing this page submits can be saved — stop immediately
              // rather than burning CPU on every remaining game.
              staleClient = true;
              break;
            }
            if (saveError) {
              failedIds.add(game.id);
              failures.push({ gameId: game.id, reason: saveError });
            } else {
              done++;
              found += result.blunders.length;
            }
          } catch (err) {
            const reason = err instanceof Error ? err.message : "analysis error";
            if (/failed to start|worker error|dead/i.test(reason)) {
              consecutiveStartFailures++;
            } else {
              consecutiveStartFailures = 0;
            }
            failedIds.add(game.id);
            failures.push({ gameId: game.id, reason });
            reportError("analysis", reason, { gameId: game.id, consecutiveStartFailures });
            if (consecutiveStartFailures >= MAX_START_FAILURES) {
              reportError("engine", "engine failed to start repeatedly — run aborted", {
                failures: consecutiveStartFailures,
              });
              stopped = true;
              break;
            }
            if (engine.isDead) {
              // Replace the dead worker so the rest of the batch continues.
              engines[slot] = new Engine(ENGINE_NODES);
            }
          }
          report("", total);
        }
      };
      await Promise.all(engines.map((_, slot) => worker(slot)));
      await opts.onBatchSaved?.();
      if (opts.shouldStop()) stopped = true;
    }
  } finally {
    for (const e of engines) e?.terminate();
    document.removeEventListener("visibilitychange", onVisible);
    await lock.current?.release().catch(() => {});
  }

  return { done, found, failures, stopped: stopped || opts.shouldStop(), staleClient };
}
