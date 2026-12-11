import { and, eq, isNull, sql, type SQL } from "drizzle-orm";
import { blunders, games, srs } from "./schema";

/**
 * The games that belong to the profile as it is linked *now*.
 *
 * Games imported under a username that has since been replaced are archived
 * rather than deleted — they remain in the database and in a data export, and
 * relinking that username restores them — but they must not feed the profile,
 * or two different players' histories end up averaged into one diagnosis.
 *
 * Every read of `games` outside sync/export/deletion goes through this, and
 * every read of `blunders` or `srs` through activeBlunders / activeSrs below.
 */
export function activeGames(userId: string, ...extra: (SQL | undefined)[]) {
  return and(eq(games.userId, userId), isNull(games.archivedAt), ...extra);
}

/** Blunders from active games only: an archived game's mistakes leave the profile with it. */
export function activeBlunders(userId: string, ...extra: (SQL | undefined)[]) {
  return and(
    eq(blunders.userId, userId),
    sql`exists (select 1 from ${games} where ${games.id} = ${blunders.gameId} and ${games.archivedAt} is null)`,
    ...extra,
  );
}

/** Review-ladder rows whose blunder comes from an active game. */
export function activeSrs(userId: string, ...extra: (SQL | undefined)[]) {
  return and(
    eq(srs.userId, userId),
    sql`exists (select 1 from ${blunders} inner join ${games} on ${games.id} = ${blunders.gameId} where ${blunders.id} = ${srs.blunderId} and ${games.archivedAt} is null)`,
    ...extra,
  );
}
