import { and, asc, desc, eq, gte, lte, or, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { blunders, games, srs } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { activeGames } from "@/lib/games-scope";
import { todayFor } from "@/lib/user-day";
import type { TrainQueueItem } from "@/lib/types";

// Focused decks: each filter narrows the queue to one mistake family.
function focusCondition(focus: string | null): SQL | undefined {
  switch (focus) {
    case "giveaways":
      return sql`${blunders.tags} ?| array['hung_piece','missed_opponent_threat']`;
    case "tactics":
      return sql`${blunders.tags} ?| array['missed_tactic','missed_mate']`;
    case "endgame":
      return eq(blunders.phase, "endgame");
    case "opening":
      return eq(blunders.phase, "opening");
    case "winning":
      // You were clearly better and threw it away — conversion training.
      return gte(blunders.evalBefore, 150);
    default:
      return undefined;
  }
}

export async function GET(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const url = new URL(req.url);
  const focus = url.searchParams.get("focus");
  const today = await todayFor(userId);

  const rows = await db
    .select({
      b: blunders,
      opening: games.opening,
      gameUrl: games.url,
      playedAt: games.playedAt,
      myRating: games.myRating,
      oppRating: games.oppRating,
      color: games.color,
    })
    .from(blunders)
    .innerJoin(games, eq(blunders.gameId, games.id))
    .leftJoin(srs, eq(srs.blunderId, blunders.id))
    .where(
      and(
        eq(blunders.userId, userId),
        activeGames(userId),
        or(isNull(srs.blunderId), and(eq(srs.retired, false), lte(srs.dueOn, today))),
        focusCondition(focus),
      ),
    )
    .orderBy(asc(srs.dueOn), desc(games.playedAt))
    .limit(30);

  const queue: TrainQueueItem[] = rows.map((r) => ({
    id: r.b.id,
    fen: r.b.fen,
    color: r.color as "white" | "black",
    playedSan: r.b.playedSan,
    playedUci: r.b.playedUci,
    bestSan: r.b.bestSan,
    bestUci: r.b.bestUci,
    pv: r.b.pv ?? [],
    evalBefore: r.b.evalBefore,
    evalAfter: r.b.evalAfter,
    cpLoss: r.b.cpLoss,
    mateBefore: r.b.mateBefore,
    mateAfter: r.b.mateAfter,
    clockBefore: r.b.clockBefore,
    timeSpent: r.b.timeSpent,
    phase: r.b.phase,
    severity: r.b.severity,
    tags: r.b.tags ?? [],
    moveNumber: r.b.moveNumber,
    oppLastMove: r.b.oppLastMove,
    oppLastUci: r.b.oppLastUci,
    opening: r.opening,
    gameUrl: r.gameUrl,
    playedAt: r.playedAt?.toISOString() ?? null,
    myRating: r.myRating,
    oppRating: r.oppRating,
  }));

  return Response.json({ queue });
}
