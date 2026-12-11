import { desc, inArray, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { games } from "@/lib/schema";
import { activeGames } from "@/lib/games-scope";
import { requireUser } from "@/lib/auth";

const TIME_CLASS_RE = /^[a-z0-9_-]{1,20}$/i;

export async function GET(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const url = new URL(req.url);
  const parsed = parseInt(url.searchParams.get("limit") ?? "50", 10);
  const limit = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 200) : 50;
  const timeClasses = (url.searchParams.get("timeClasses") ?? "")
    .split(",")
    .filter((c) => TIME_CLASS_RE.test(c))
    .slice(0, 10);

  const [unanalyzed, all] = await Promise.all([
    // Newest games first, optionally restricted to selected time classes.
    // Games whose analysis was rejected are excluded — retrying them without
    // a changed analyzer would only loop.
    db
      .select({
        id: games.id,
        pgn: games.pgn,
        color: games.color,
        timeControl: games.timeControl,
        url: games.url,
      })
      .from(games)
      .where(
        activeGames(
          userId,
          isNull(games.analyzedAt),
          isNull(games.analysisError),
          timeClasses.length ? inArray(games.timeClass, timeClasses) : undefined,
        ),
      )
      .orderBy(desc(games.playedAt))
      .limit(limit),
    db
      .select({
        timeClass: games.timeClass,
        analyzedAt: games.analyzedAt,
        analysisError: games.analysisError,
      })
      .from(games)
      .where(activeGames(userId)),
  ]);

  const unanalyzedByClass: Record<string, number> = {};
  const totalByClass: Record<string, number> = {};
  const analyzedByClass: Record<string, number> = {};
  let analyzed = 0;
  let skipped = 0;
  for (const g of all) {
    const k = g.timeClass ?? "other";
    totalByClass[k] = (totalByClass[k] ?? 0) + 1;
    if (g.analyzedAt) {
      analyzed++;
      analyzedByClass[k] = (analyzedByClass[k] ?? 0) + 1;
    } else if (g.analysisError) {
      skipped++;
    } else {
      unanalyzedByClass[k] = (unanalyzedByClass[k] ?? 0) + 1;
    }
  }

  return Response.json({
    games: unanalyzed,
    analyzed,
    total: all.length,
    skipped,
    unanalyzedByClass,
    totalByClass,
    analyzedByClass,
  });
}
