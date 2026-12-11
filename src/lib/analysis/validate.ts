// Validation for client-submitted analysis results. The engine runs in the
// browser, so the server can't reproduce evaluations — but it can enforce
// strict structural bounds and verify every claim that is derivable from the
// stored PGN: the ply exists, the FEN matches the position at that ply, the
// played move is the move actually played, and the "best" move is legal.

import { Chess } from "chess.js";
import {
  ALREADY_LOST_CP,
  ANALYZER_VERSION,
  BLUNDER_CP,
  CLAMP_CP,
  ENGINE_BUILD,
  ENGINE_NODES,
  type AnalysisResult,
  type AnalyzerMeta,
  type BlunderPayload,
} from "../types";

export const MAX_RESULTS_PER_REQUEST = 50;
export const MAX_BLUNDERS_PER_GAME = 60;

const VALID_TAGS = new Set([
  "hung_piece",
  "missed_opponent_threat",
  "missed_tactic",
  "missed_mate",
  "allowed_mate",
  "time_pressure",
  "snap_move",
  "opening",
  "unclassified",
]);
const VALID_PHASES = new Set(["opening", "middlegame", "endgame"]);
const VALID_SEVERITIES = new Set(["losing", "advantage_lost", "still_winning"]);

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const SAN_RE = /^[KQRBNOa-hx1-8=+#-]{2,10}$/;

function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}

function isNum(v: unknown, min: number, max: number): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}

function isStr(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length > 0 && v.length <= max;
}

/**
 * Structural validation of the analyzer metadata the client claims it used.
 *
 * Every rejection here means the caller is not the analyzer this server
 * supports — in practice a browser tab still running a bundle from before the
 * last deploy. That tab will keep analyzing and keep failing, so the reason is
 * reported with a `stale_client` code the current client turns into "reload".
 */
export function validateAnalyzerMeta(meta: unknown): string | null {
  if (typeof meta !== "object" || meta === null) {
    return "missing analyzer metadata — this page is running an outdated version, reload it";
  }
  const m = meta as Record<string, unknown>;
  if (m.version !== ANALYZER_VERSION) return `unsupported analyzer version ${String(m.version)}`;
  if (m.engine !== ENGINE_BUILD) return `unsupported engine ${String(m.engine)}`;
  if (m.nodes !== ENGINE_NODES) return `unsupported node budget ${String(m.nodes)}`;
  if (m.blunderCp !== BLUNDER_CP) return `unsupported blunder threshold ${String(m.blunderCp)}`;
  return null;
}

export function normalizedAnalyzerMeta(): AnalyzerMeta {
  return {
    version: ANALYZER_VERSION,
    engine: ENGINE_BUILD,
    nodes: ENGINE_NODES,
    blunderCp: BLUNDER_CP,
  };
}

/** Structural validation of one game result. Returns a reason or null if ok. */
export function validateResultShape(r: unknown): string | null {
  if (typeof r !== "object" || r === null) return "result is not an object";
  const res = r as Record<string, unknown>;
  if (!isStr(res.gameId, 64)) return "invalid gameId";
  if (!isInt(res.moveCount, 0, 1000)) return "invalid moveCount";
  if (!Array.isArray(res.blunders)) return "blunders is not an array";
  if (res.blunders.length > MAX_BLUNDERS_PER_GAME) {
    return `too many blunders (${res.blunders.length} > ${MAX_BLUNDERS_PER_GAME})`;
  }
  for (let i = 0; i < res.blunders.length; i++) {
    const reason = validateBlunderShape(res.blunders[i]);
    if (reason) return `blunder ${i}: ${reason}`;
  }
  return null;
}

function validateBlunderShape(b: unknown): string | null {
  if (typeof b !== "object" || b === null) return "not an object";
  const p = b as Record<string, unknown>;
  if (!isInt(p.ply, 0, 999)) return "invalid ply";
  if (!isInt(p.moveNumber, 1, 500)) return "invalid moveNumber";
  if (!isStr(p.fen, 100)) return "invalid fen";
  try {
    new Chess(p.fen as string);
  } catch {
    return "fen does not parse";
  }
  if (p.oppLastMove !== null && !(isStr(p.oppLastMove, 10) && SAN_RE.test(p.oppLastMove as string)))
    return "invalid oppLastMove";
  if (p.oppLastUci !== null && !(isStr(p.oppLastUci, 5) && UCI_RE.test(p.oppLastUci as string)))
    return "invalid oppLastUci";
  if (!isStr(p.playedSan, 10) || !SAN_RE.test(p.playedSan as string)) return "invalid playedSan";
  if (!isStr(p.playedUci, 5) || !UCI_RE.test(p.playedUci as string)) return "invalid playedUci";
  if (!isStr(p.bestSan, 10) || !SAN_RE.test(p.bestSan as string)) return "invalid bestSan";
  if (!isStr(p.bestUci, 5) || !UCI_RE.test(p.bestUci as string)) return "invalid bestUci";
  if (
    !Array.isArray(p.pv) ||
    p.pv.length > 10 ||
    p.pv.some((m) => !isStr(m, 10) || !SAN_RE.test(m as string))
  )
    return "invalid pv";
  if (!isInt(p.evalBefore, -CLAMP_CP, CLAMP_CP)) return "invalid evalBefore";
  if (!isInt(p.evalAfter, -CLAMP_CP, CLAMP_CP)) return "invalid evalAfter";
  if (p.cpLoss !== (p.evalBefore as number) - (p.evalAfter as number))
    return "cpLoss does not match evals";
  if ((p.cpLoss as number) < BLUNDER_CP) return "cpLoss below blunder threshold";
  if ((p.evalBefore as number) < ALREADY_LOST_CP) return "position already lost before move";
  if (p.mateBefore !== null && !isInt(p.mateBefore, -200, 200)) return "invalid mateBefore";
  if (p.mateAfter !== null && !isInt(p.mateAfter, -200, 200)) return "invalid mateAfter";
  if (p.clockBefore !== null && !isNum(p.clockBefore, 0, 86_400)) return "invalid clockBefore";
  if (p.clockAfter !== null && !isNum(p.clockAfter, 0, 86_400)) return "invalid clockAfter";
  // Slightly negative is possible with lag compensation on increments.
  if (p.timeSpent !== null && !isNum(p.timeSpent, -10, 86_400)) return "invalid timeSpent";
  if (!isStr(p.phase, 20) || !VALID_PHASES.has(p.phase as string)) return "invalid phase";
  if (!isStr(p.severity, 20) || !VALID_SEVERITIES.has(p.severity as string))
    return "invalid severity";
  // Validity + uniqueness bound the length to the tag vocabulary — never a
  // tighter cap than the analyzer can emit (see analyzer.ts tag paths).
  if (
    !Array.isArray(p.tags) ||
    p.tags.length === 0 ||
    p.tags.length > VALID_TAGS.size ||
    new Set(p.tags).size !== p.tags.length ||
    p.tags.some((t) => !VALID_TAGS.has(t as string))
  )
    return "invalid tags";
  return null;
}

/**
 * Verify a structurally valid result against the game it claims to analyze.
 * Replays the stored PGN and checks every derivable claim.
 */
export function verifyAgainstGame(
  r: AnalysisResult,
  game: { pgn: string; color: string },
): string | null {
  const chess = new Chess();
  try {
    chess.loadPgn(game.pgn);
  } catch {
    return "stored PGN does not parse";
  }
  const moves = chess.history({ verbose: true });
  if (r.moveCount !== moves.length) {
    return `moveCount ${r.moveCount} does not match PGN (${moves.length})`;
  }
  const userColor = game.color === "white" ? "w" : "b";

  const seenPlies = new Set<number>();
  for (const b of r.blunders as BlunderPayload[]) {
    if (seenPlies.has(b.ply)) return `duplicate ply ${b.ply}`;
    seenPlies.add(b.ply);
    const mv = moves[b.ply];
    if (!mv) return `ply ${b.ply} beyond game length`;
    if (mv.color !== userColor) return `ply ${b.ply} is not the user's move`;
    if (mv.before !== b.fen) return `fen mismatch at ply ${b.ply}`;
    if (mv.san !== b.playedSan || mv.lan !== b.playedUci)
      return `played move mismatch at ply ${b.ply}`;
    // The opponent's previous move must be the one the PGN records.
    const prev = b.ply > 0 ? moves[b.ply - 1] : null;
    if (b.oppLastMove !== null || b.oppLastUci !== null) {
      if (!prev) return `oppLastMove without a previous move at ply ${b.ply}`;
      if (b.oppLastMove !== null && prev.san !== b.oppLastMove)
        return `oppLastMove mismatch at ply ${b.ply}`;
      if (b.oppLastUci !== null && prev.lan !== b.oppLastUci)
        return `oppLastUci mismatch at ply ${b.ply}`;
    }
    // The claimed best move must be legal, and its SAN must be that move's.
    const board = new Chess(b.fen);
    const best = board
      .moves({ verbose: true })
      .find(
        (m) =>
          m.from === b.bestUci.slice(0, 2) &&
          m.to === b.bestUci.slice(2, 4) &&
          (b.bestUci.length < 5 || m.promotion === b.bestUci[4]),
      );
    if (!best) return `best move illegal at ply ${b.ply}`;
    if (best.san !== b.bestSan) return `bestSan mismatch at ply ${b.ply}`;
    // The PV must be a legal line from the position, starting with the best move.
    if (b.pv.length > 0) {
      if (b.pv[0] !== b.bestSan) return `pv does not start with the best move at ply ${b.ply}`;
      const line = new Chess(b.fen);
      for (const san of b.pv) {
        try {
          line.move(san);
        } catch {
          return `illegal pv move "${san}" at ply ${b.ply}`;
        }
      }
    }
  }
  return null;
}
