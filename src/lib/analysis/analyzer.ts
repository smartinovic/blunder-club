"use client";

// Walks one game with the engine and extracts tagged blunders.
// TypeScript port of reference/analyze.py, the original Python pipeline.

import { Chess, type Move } from "chess.js";
import {
  ALREADY_LOST_CP,
  BLUNDER_CP,
  CLAMP_CP,
  type BlunderPayload,
  type GameForAnalysis,
} from "../types";
import { Engine, MATE_SCORE, type EngineEval } from "./engine";

const clamp = (cp: number) => Math.max(-CLAMP_CP, Math.min(CLAMP_CP, cp));

function phaseOf(board: Chess): "opening" | "middlegame" | "endgame" {
  if (board.moveNumber() <= 10) return "opening";
  let minorMajor = 0;
  for (const row of board.board()) {
    for (const sq of row) {
      if (sq && sq.type !== "p" && sq.type !== "k") minorMajor++;
    }
  }
  return minorMajor <= 6 ? "endgame" : "middlegame";
}

function severityOf(after: number): BlunderPayload["severity"] {
  if (after < -100) return "losing";
  if (after <= 150) return "advantage_lost";
  return "still_winning";
}

function parseClock(comment: string | undefined): number | null {
  const m = comment?.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

function parseIncrement(timeControl: string | null): number {
  const m = timeControl?.match(/\+(\d+)/);
  return m ? parseInt(m[1], 10) : 0;
}

function parseBaseSeconds(timeControl: string | null): number {
  const m = timeControl?.match(/^(\d+)/);
  return m ? parseInt(m[1], 10) : 600;
}

function findMove(board: Chess, uci: string): Move | null {
  const from = uci.slice(0, 2);
  const to = uci.slice(2, 4);
  return (
    board
      .moves({ verbose: true })
      .find((m) => m.from === from && m.to === to && (uci.length < 5 || m.promotion === uci[4])) ?? null
  );
}

/** Terminal positions get a fixed eval; otherwise ask the engine. */
async function probe(fen: string, engine: Engine): Promise<EngineEval> {
  const b = new Chess(fen);
  if (b.isGameOver()) {
    if (b.isCheckmate()) {
      const whiteWins = b.turn() === "b";
      return { cpWhite: whiteWins ? MATE_SCORE : -MATE_SCORE, mate: whiteWins ? 0 : -0, pv: [] };
    }
    return { cpWhite: 0, mate: null, pv: [] };
  }
  return engine.analyse(fen);
}

export async function analyzeGame(
  game: GameForAnalysis,
  engine: Engine,
  onPosition?: (done: number, total: number) => void,
): Promise<{ moveCount: number; blunders: BlunderPayload[] }> {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const moves = chess.history({ verbose: true });
  if (moves.length === 0) return { moveCount: 0, blunders: [] };

  const clockByFen = new Map<string, string>();
  for (const c of chess.getComments()) {
    if (!clockByFen.has(c.fen)) clockByFen.set(c.fen, c.comment);
  }

  const userColor = game.color === "white" ? "w" : "b";
  const sign = userColor === "w" ? 1 : -1;
  const increment = parseIncrement(game.timeControl);
  // Time-discipline tags scale with the time control; in bullet they're noise.
  const base = parseBaseSeconds(game.timeControl);
  const snapThresh = base >= 600 ? 5 : base >= 300 ? 3 : base >= 180 ? 2 : 0;
  const pressureThresh = base >= 600 ? 60 : base >= 180 ? 20 : 0;

  const blunders: BlunderPayload[] = [];
  let prev = await probe(moves[0].before, engine);
  const prevClock: Record<string, number | null> = { w: null, b: null };
  let oppLastMove: string | null = null;
  let oppLastUci: string | null = null;

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const cur = await probe(mv.after, engine);
    onPosition?.(i + 1, moves.length);

    const clockAfter = parseClock(clockByFen.get(mv.after));

    if (mv.color === userColor) {
      const before = clamp(sign * prev.cpWhite);
      const after = clamp(sign * cur.cpWhite);
      const cpLoss = before - after;
      const clockBefore = prevClock[mv.color];
      const timeSpent =
        clockBefore !== null && clockAfter !== null
          ? Math.round((clockBefore - clockAfter + increment) * 10) / 10
          : null;

      if (cpLoss >= BLUNDER_CP && before >= ALREADY_LOST_CP && prev.pv.length > 0) {
        const boardBefore = new Chess(mv.before);
        const boardAfter = new Chess(mv.after);
        const fullmove = boardBefore.moveNumber();
        const phase = phaseOf(boardBefore);
        const bestMove = findMove(boardBefore, prev.pv[0]);
        if (!bestMove) {
          prev = cur;
          if (clockAfter !== null) prevClock[mv.color] = clockAfter;
          continue;
        }

        const tags: string[] = [];

        // Hung piece vs missed pre-existing threat: check the engine's best
        // reply first, then the reply actually played in the game — either
        // capturing one of our pieces is evidence.
        const engineReply = cur.pv[0] ? findMove(boardAfter, cur.pv[0]) : null;
        const gameReply = moves[i + 1] && moves[i + 1].color !== userColor ? moves[i + 1] : null;
        const reply = engineReply?.captured ? engineReply : gameReply?.captured ? gameReply : null;
        if (reply?.captured) {
          const victimSq = reply.to;
          const victimNow = boardAfter.get(victimSq as Parameters<Chess["get"]>[0]);
          if (victimNow && victimNow.color === userColor) {
            const wasThere = boardBefore.get(victimSq as Parameters<Chess["get"]>[0]);
            const oppColor = userColor === "w" ? "b" : "w";
            const attackedBefore = boardBefore.isAttacked(
              victimSq as Parameters<Chess["isAttacked"]>[0],
              oppColor,
            );
            if (wasThere && wasThere.color === userColor && wasThere.type === victimNow.type && attackedBefore) {
              tags.push("missed_opponent_threat");
            } else {
              tags.push("hung_piece");
            }
          }
        }

        const userHadMate = prev.mate !== null && (userColor === "w" ? prev.mate > 0 : prev.mate < 0);
        if (userHadMate) {
          tags.push("missed_mate");
        } else if ((bestMove.captured || bestMove.san.includes("+") || bestMove.san.includes("#")) && cpLoss >= 300) {
          tags.push("missed_tactic");
        }
        if (cur.mate !== null && (userColor === "w" ? cur.mate < 0 : cur.mate > 0)) {
          tags.push("allowed_mate");
        }
        if (pressureThresh > 0 && clockBefore !== null && clockBefore < pressureThresh) {
          tags.push("time_pressure");
        }
        // timeSpent already accounts for the increment (clock delta + increment
        // = real thinking time), so compare it to the threshold directly.
        if (snapThresh > 0 && timeSpent !== null && timeSpent <= snapThresh) {
          tags.push("snap_move");
        }
        if (phase === "opening") tags.push("opening");
        if (tags.length === 0) tags.push("unclassified");

        // PV in SAN, up to 5 moves.
        const pvSan: string[] = [];
        const pvBoard = new Chess(mv.before);
        for (const u of prev.pv.slice(0, 5)) {
          const m = findMove(pvBoard, u);
          if (!m) break;
          pvSan.push(m.san);
          pvBoard.move(m);
        }

        blunders.push({
          ply: i,
          moveNumber: fullmove,
          fen: mv.before,
          oppLastMove,
          oppLastUci,
          playedSan: mv.san,
          playedUci: mv.lan,
          bestSan: bestMove.san,
          bestUci: prev.pv[0],
          pv: pvSan,
          evalBefore: before,
          evalAfter: after,
          cpLoss,
          mateBefore: prev.mate,
          mateAfter: cur.mate,
          clockBefore,
          clockAfter,
          timeSpent,
          phase,
          severity: severityOf(after),
          tags,
        });
      }
    } else {
      oppLastMove = mv.san;
      oppLastUci = mv.lan;
    }

    if (clockAfter !== null) prevClock[mv.color] = clockAfter;
    prev = cur;
  }

  return { moveCount: moves.length, blunders };
}
