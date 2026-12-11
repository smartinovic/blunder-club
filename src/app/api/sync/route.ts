import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { games, linkedAccounts } from "@/lib/schema";
import { fetchGames, fetchProfile, type FetchedGame } from "@/lib/platforms";
import { applyBackfill, MAX_STORED_GAMES, minMaxPlayed, nextSyncCursor, type SyncCursor } from "@/lib/sync";
import { fitUnderCap } from "@/lib/game-cap";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import type { Platform } from "@/lib/types";

export const maxDuration = 120;

const SYNC_MAX = 500; // per incremental sync request
const FULL_MAX = 1500; // "full history" = up to this many most recent games

async function insertGames(
  userId: string,
  platform: Platform,
  username: string,
  fetched: FetchedGame[],
) {
  let inserted = 0;
  for (let i = 0; i < fetched.length; i += 50) {
    const chunk = fetched.slice(i, i + 50);
    const rows = await db
      .insert(games)
      .values(
        chunk.map((g) => ({
          userId,
          platform,
          username,
          externalId: g.externalId,
          url: g.url,
          pgn: g.pgn,
          timeClass: g.timeClass,
          timeControl: g.timeControl,
          color: g.color,
          myRating: g.myRating,
          oppRating: g.oppRating,
          result: g.result,
          termination: g.termination,
          opening: g.opening,
          eco: g.eco,
          playedAt: g.playedAt,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: games.id });
    inserted += rows.length;
  }
  return inserted;
}

export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const body = (await req.json()) as { platform?: unknown; full?: unknown };
  if (body.platform !== "chesscom" && body.platform !== "lichess") {
    return Response.json({ error: "Invalid platform" }, { status: 400 });
  }
  const platform: Platform = body.platform;
  const full = body.full === true;

  // Sync pulls from chess.com/lichess with the server's IP and the app's
  // user-agent: one runaway client can get everyone throttled.
  const limit = await rateLimit(userId, "sync", 12, 600);
  if (!limit.ok) {
    return tooManyRequests(limit, "Syncing too often — wait a moment and try again.");
  }

  const [account] = await db
    .select()
    .from(linkedAccounts)
    .where(and(eq(linkedAccounts.userId, userId), eq(linkedAccounts.platform, platform)));
  if (!account) {
    return Response.json({ error: "No linked account for this platform" }, { status: 404 });
  }

  const [{ games: fetched, capped }, profile] = await Promise.all([
    fetchGames(platform, account.username, account.lastSyncedAt, null, full ? FULL_MAX : SYNC_MAX, full),
    fetchProfile(platform, account.username),
  ]);

  const fit = await fitUnderCap(userId, platform, fetched);
  let limitReached = fit.limited;
  let inserted = await insertGames(userId, platform, account.username, fit.games);

  let cursor: SyncCursor = nextSyncCursor(
    {
      lastSyncedAt: account.lastSyncedAt,
      backfillSince: account.backfillSince,
      backfillUntil: account.backfillUntil,
    },
    { full, capped, ...minMaxPlayed(fetched) },
  );

  // Work an open backfill gap (from an earlier truncated sync) with whatever
  // budget this request has left.
  let backfillRemaining = false;
  if (!full && cursor.backfillSince && cursor.backfillUntil) {
    if (fetched.length < SYNC_MAX) {
      const budget = Math.max(100, SYNC_MAX - fetched.length);
      const backfill = await fetchGames(
        platform,
        account.username,
        cursor.backfillSince,
        cursor.backfillUntil,
        budget,
        false,
      );
      const backfillFit = await fitUnderCap(userId, platform, backfill.games);
      limitReached ||= backfillFit.limited;
      inserted += await insertGames(userId, platform, account.username, backfillFit.games);
      cursor = applyBackfill(cursor, {
        capped: backfill.capped,
        min: minMaxPlayed(backfill.games).min,
      });
      backfillRemaining = backfill.capped;
    } else {
      backfillRemaining = true;
    }
  }

  await db
    .update(linkedAccounts)
    .set({
      ratings: profile?.ratings ?? account.ratings,
      lastSyncedAt: cursor.lastSyncedAt,
      backfillSince: cursor.backfillSince,
      backfillUntil: cursor.backfillUntil,
    })
    .where(eq(linkedAccounts.id, account.id));

  return Response.json({
    fetched: fetched.length,
    inserted,
    // More games remain on the platform than this request could cover —
    // syncing again will keep filling in.
    more: !limitReached && (capped || backfillRemaining),
    // Some games were not stored: the account holds MAX_STORED_GAMES already.
    limitReached,
    maxGames: MAX_STORED_GAMES,
  });
}
