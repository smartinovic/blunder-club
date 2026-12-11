import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { blunders, games } from "@/lib/schema";
import { activeGames } from "@/lib/games-scope";
import { requireUser } from "@/lib/auth";
import type { AnalysisResult } from "@/lib/types";
import {
  MAX_RESULTS_PER_REQUEST,
  normalizedAnalyzerMeta,
  validateAnalyzerMeta,
  validateResultShape,
  verifyAgainstGame,
} from "@/lib/analysis/validate";

export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;

  let body: { results?: unknown; analyzer?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const results = body.results;
  if (!Array.isArray(results) || results.length === 0 || results.length > MAX_RESULTS_PER_REQUEST) {
    return Response.json(
      { error: `results must be 1-${MAX_RESULTS_PER_REQUEST} items` },
      { status: 400 },
    );
  }
  const metaError = validateAnalyzerMeta(body.analyzer);
  if (metaError) {
    // `code` lets the client stop the run and prompt a reload instead of
    // grinding through every remaining game for nothing.
    return Response.json({ error: metaError, code: "stale_client" }, { status: 400 });
  }

  // Fetch owned games up front — including the PGN each result is checked against.
  const gameIds = results
    .map((r) => (typeof r === "object" && r !== null ? (r as { gameId?: unknown }).gameId : null))
    .filter((id): id is string => typeof id === "string");
  const owned = gameIds.length
    ? await db
        .select({ id: games.id, pgn: games.pgn, color: games.color })
        .from(games)
        .where(activeGames(userId, inArray(games.id, gameIds)))
    : [];
  const ownedById = new Map(owned.map((g) => [g.id, g]));

  let saved = 0;
  const failed: { gameId: string; reason: string }[] = [];

  // A rejected result is recorded on the game row: /api/games excludes such
  // games from analysis batches, so one rejection can never become a
  // permanent re-analyze/re-reject loop across runs.
  const markFailed = async (gameId: string, reason: string) => {
    failed.push({ gameId, reason });
    if (ownedById.has(gameId)) {
      await db
        .update(games)
        .set({ analysisError: reason.slice(0, 300) })
        .where(and(eq(games.id, gameId), eq(games.userId, userId)));
    }
  };

  for (const raw of results) {
    const shapeError = validateResultShape(raw);
    const gameId =
      typeof raw === "object" && raw !== null && typeof (raw as { gameId?: unknown }).gameId === "string"
        ? ((raw as { gameId: string }).gameId)
        : "unknown";
    if (shapeError) {
      await markFailed(gameId, shapeError);
      continue;
    }
    const r = raw as AnalysisResult;
    const game = ownedById.get(r.gameId);
    if (!game) {
      failed.push({ gameId: r.gameId, reason: "game not found" });
      continue;
    }
    const verifyError = verifyAgainstGame(r, game);
    if (verifyError) {
      await markFailed(r.gameId, verifyError);
      continue;
    }

    // Blunder rows and the analyzed-at mark land together or not at all.
    try {
      await db.transaction(async (tx) => {
        if (r.blunders.length > 0) {
          await tx
            .insert(blunders)
            .values(
              r.blunders.map((b) => ({
                userId,
                gameId: r.gameId,
                ply: b.ply,
                moveNumber: b.moveNumber,
                fen: b.fen,
                oppLastMove: b.oppLastMove,
                oppLastUci: b.oppLastUci ?? null,
                playedSan: b.playedSan,
                playedUci: b.playedUci,
                bestSan: b.bestSan,
                bestUci: b.bestUci,
                pv: b.pv,
                evalBefore: b.evalBefore,
                evalAfter: b.evalAfter,
                cpLoss: b.cpLoss,
                mateBefore: b.mateBefore,
                mateAfter: b.mateAfter,
                clockBefore: b.clockBefore,
                clockAfter: b.clockAfter,
                timeSpent: b.timeSpent,
                phase: b.phase,
                severity: b.severity,
                tags: b.tags,
              })),
            )
            .onConflictDoNothing();
        }
        await tx
          .update(games)
          .set({
            analyzedAt: new Date(),
            moveCount: r.moveCount,
            analyzer: normalizedAnalyzerMeta(),
            analysisError: null,
          })
          .where(and(eq(games.id, r.gameId), eq(games.userId, userId)));
      });
      saved++;
    } catch {
      // Transient (connection, timeout) — not marked, so it retries later.
      failed.push({ gameId: r.gameId, reason: "database error" });
    }
  }

  return Response.json({ saved, failed });
}
