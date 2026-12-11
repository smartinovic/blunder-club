// Pure watermark/backfill-gap state machine for incremental sync — extracted
// from the route so the orchestration is unit-testable.
//
// Invariants:
// - The watermark (lastSyncedAt) only ever moves to a fetched game's
//   timestamp, never to the wall clock.
// - A truncated (capped) incremental fetch advances the watermark but records
//   the uncovered range (old watermark → oldest fetched) as a backfill gap,
//   worked off by later syncs; overlapping gaps merge into their convex hull
//   (over-covering is safe — inserts dedupe).
// - Full/first imports deliberately trim the far past, so they jump the
//   watermark and void any gap.

import type { FetchedGame } from "./platforms";

export type SyncCursor = {
  lastSyncedAt: Date | null;
  backfillSince: Date | null;
  backfillUntil: Date | null;
};

export function minMaxPlayed(fetched: Pick<FetchedGame, "playedAt">[]): {
  min: Date | null;
  max: Date | null;
} {
  let min: Date | null = null;
  let max: Date | null = null;
  for (const g of fetched) {
    if (!g.playedAt) continue;
    if (!min || g.playedAt < min) min = g.playedAt;
    if (!max || g.playedAt > max) max = g.playedAt;
  }
  return { min, max };
}

/** New cursor state after the main (incremental or full) fetch. */
export function nextSyncCursor(
  cursor: SyncCursor,
  fetch: { full: boolean; capped: boolean; min: Date | null; max: Date | null },
): SyncCursor {
  const firstSync = !cursor.lastSyncedAt;
  if (fetch.full || firstSync) {
    // The cap trims the far past by design — no gap to remember.
    return {
      lastSyncedAt: fetch.max ?? cursor.lastSyncedAt,
      backfillSince: null,
      backfillUntil: null,
    };
  }
  if (fetch.capped) {
    return {
      lastSyncedAt: fetch.max ?? cursor.lastSyncedAt,
      backfillSince: cursor.backfillSince ?? cursor.lastSyncedAt,
      backfillUntil: fetch.min ?? cursor.backfillUntil,
    };
  }
  return {
    lastSyncedAt:
      fetch.max && (!cursor.lastSyncedAt || fetch.max > cursor.lastSyncedAt)
        ? fetch.max
        : cursor.lastSyncedAt,
    backfillSince: cursor.backfillSince,
    backfillUntil: cursor.backfillUntil,
  };
}

/** New cursor state after a backfill fetch worked (part of) the gap. */
export function applyBackfill(
  cursor: SyncCursor,
  fetch: { capped: boolean; min: Date | null },
): SyncCursor {
  if (!fetch.capped) {
    return { ...cursor, backfillSince: null, backfillUntil: null };
  }
  // Still truncated: the gap shrinks from the top down to the oldest fetched.
  return { ...cursor, backfillUntil: fetch.min ?? cursor.backfillUntil };
}

/**
 * Most games one user may keep stored, archived ones included. Two full
 * history imports (1,500 each) plus room to keep syncing. Without a cap,
 * linking one big public account after another fills the shared database:
 * replaced accounts' games are archived, never deleted.
 */
export const MAX_STORED_GAMES = 4000;

/**
 * How `incoming` new games fit under the cap: archived games go first (oldest
 * first, up to `purgeArchived`), then only `accept` of the incoming games fit.
 */
export function planRoom(
  stored: number,
  archived: number,
  incoming: number,
  max = MAX_STORED_GAMES,
): { purgeArchived: number; accept: number } {
  const over = Math.max(0, stored + incoming - max);
  const purgeArchived = Math.min(archived, over);
  const accept = Math.max(0, Math.min(incoming, max - (stored - purgeArchived)));
  return { purgeArchived, accept };
}

/** The newest `n` games, for when only part of a fetch fits. */
export function newestGames<T extends Pick<FetchedGame, "playedAt">>(fetched: T[], n: number): T[] {
  if (n >= fetched.length) return fetched;
  return [...fetched]
    .sort((a, b) => (b.playedAt?.getTime() ?? 0) - (a.playedAt?.getTime() ?? 0))
    .slice(0, Math.max(0, n));
}
