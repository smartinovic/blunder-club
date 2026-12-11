import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "./db";
import { games } from "./schema";
import type { FetchedGame } from "./platforms";
import { MAX_STORED_GAMES, newestGames, planRoom } from "./sync";
import type { Platform } from "./types";

/**
 * The part of `fetched` that may be stored without passing MAX_STORED_GAMES.
 * Games already stored don't count (re-running a full import is a no-op);
 * archived games are deleted, oldest first, before new ones are turned away.
 */
export async function fitUnderCap(
  userId: string,
  platform: Platform,
  fetched: FetchedGame[],
  max = MAX_STORED_GAMES,
): Promise<{ games: FetchedGame[]; limited: boolean }> {
  if (!fetched.length) return { games: fetched, limited: false };
  const known = new Set(
    (
      await db
        .select({ externalId: games.externalId })
        .from(games)
        .where(
          and(
            eq(games.userId, userId),
            eq(games.platform, platform),
            inArray(
              games.externalId,
              fetched.map((g) => g.externalId),
            ),
          ),
        )
    ).map((r) => r.externalId),
  );
  const fresh = fetched.filter((g) => !known.has(g.externalId));
  if (!fresh.length) return { games: fresh, limited: false };

  const [counts] = await db
    .select({
      stored: sql<number>`count(*)::int`,
      archived: sql<number>`count(${games.archivedAt})::int`,
    })
    .from(games)
    .where(eq(games.userId, userId));
  const { purgeArchived, accept } = planRoom(counts.stored, counts.archived, fresh.length, max);
  if (purgeArchived > 0) {
    // Their blunders, review state and training log go with them (cascade).
    const oldest = db
      .select({ id: games.id })
      .from(games)
      .where(and(eq(games.userId, userId), isNotNull(games.archivedAt)))
      .orderBy(asc(games.playedAt))
      .limit(purgeArchived);
    await db.delete(games).where(inArray(games.id, oldest));
  }
  return { games: newestGames(fresh, accept), limited: accept < fresh.length };
}
