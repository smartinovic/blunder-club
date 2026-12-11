import { describe, expect, it } from "vitest";
import {
  applyBackfill,
  MAX_STORED_GAMES,
  minMaxPlayed,
  newestGames,
  nextSyncCursor,
  planRoom,
  type SyncCursor,
} from "@/lib/sync";

const d = (s: string) => new Date(s);

const EMPTY: SyncCursor = { lastSyncedAt: null, backfillSince: null, backfillUntil: null };

describe("nextSyncCursor", () => {
  it("first sync: watermarks the newest fetched game, no gap even when capped", () => {
    const next = nextSyncCursor(EMPTY, {
      full: false,
      capped: true,
      min: d("2026-01-01"),
      max: d("2026-08-01"),
    });
    expect(next.lastSyncedAt).toEqual(d("2026-08-01"));
    expect(next.backfillSince).toBeNull();
    expect(next.backfillUntil).toBeNull();
  });

  it("full import: jumps the watermark and voids any existing gap", () => {
    const cursor: SyncCursor = {
      lastSyncedAt: d("2026-06-01"),
      backfillSince: d("2026-05-01"),
      backfillUntil: d("2026-05-20"),
    };
    const next = nextSyncCursor(cursor, {
      full: true,
      capped: true,
      min: d("2025-01-01"),
      max: d("2026-08-10"),
    });
    expect(next.lastSyncedAt).toEqual(d("2026-08-10"));
    expect(next.backfillSince).toBeNull();
    expect(next.backfillUntil).toBeNull();
  });

  it("normal incremental: watermark advances to the newest game timestamp", () => {
    const cursor: SyncCursor = { ...EMPTY, lastSyncedAt: d("2026-08-01") };
    const next = nextSyncCursor(cursor, {
      full: false,
      capped: false,
      min: d("2026-08-02"),
      max: d("2026-08-15"),
    });
    expect(next.lastSyncedAt).toEqual(d("2026-08-15"));
    expect(next.backfillSince).toBeNull();
  });

  it("empty incremental fetch: the watermark stays put (never the wall clock)", () => {
    const cursor: SyncCursor = { ...EMPTY, lastSyncedAt: d("2026-08-01") };
    const next = nextSyncCursor(cursor, { full: false, capped: false, min: null, max: null });
    expect(next.lastSyncedAt).toEqual(d("2026-08-01"));
  });

  it("capped incremental: advances the watermark AND records the uncovered gap", () => {
    const cursor: SyncCursor = { ...EMPTY, lastSyncedAt: d("2026-06-01") };
    const next = nextSyncCursor(cursor, {
      full: false,
      capped: true,
      min: d("2026-07-15"),
      max: d("2026-08-20"),
    });
    expect(next.lastSyncedAt).toEqual(d("2026-08-20"));
    // The games between the old watermark and the oldest fetched are owed.
    expect(next.backfillSince).toEqual(d("2026-06-01"));
    expect(next.backfillUntil).toEqual(d("2026-07-15"));
  });

  it("a second truncated sync merges gaps into their convex hull", () => {
    const cursor: SyncCursor = {
      lastSyncedAt: d("2026-08-20"),
      backfillSince: d("2026-06-01"),
      backfillUntil: d("2026-07-15"),
    };
    const next = nextSyncCursor(cursor, {
      full: false,
      capped: true,
      min: d("2026-08-25"),
      max: d("2026-09-01"),
    });
    expect(next.lastSyncedAt).toEqual(d("2026-09-01"));
    expect(next.backfillSince).toEqual(d("2026-06-01")); // keeps the older lower bound
    expect(next.backfillUntil).toEqual(d("2026-08-25"));
  });
});

describe("applyBackfill", () => {
  const cursor: SyncCursor = {
    lastSyncedAt: d("2026-08-20"),
    backfillSince: d("2026-06-01"),
    backfillUntil: d("2026-07-15"),
  };

  it("clears the gap when the backfill range is exhausted", () => {
    const next = applyBackfill(cursor, { capped: false, min: d("2026-06-02") });
    expect(next.backfillSince).toBeNull();
    expect(next.backfillUntil).toBeNull();
    expect(next.lastSyncedAt).toEqual(d("2026-08-20"));
  });

  it("shrinks the gap from the top when still truncated — guaranteed progress", () => {
    const next = applyBackfill(cursor, { capped: true, min: d("2026-06-20") });
    expect(next.backfillSince).toEqual(d("2026-06-01"));
    expect(next.backfillUntil).toEqual(d("2026-06-20"));
  });
});

describe("minMaxPlayed", () => {
  it("finds the range and ignores missing timestamps", () => {
    const { min, max } = minMaxPlayed([
      { playedAt: d("2026-08-05") },
      { playedAt: null },
      { playedAt: d("2026-08-01") },
      { playedAt: d("2026-08-10") },
    ]);
    expect(min).toEqual(d("2026-08-01"));
    expect(max).toEqual(d("2026-08-10"));
  });

  it("returns nulls for an empty fetch", () => {
    expect(minMaxPlayed([])).toEqual({ min: null, max: null });
  });
});

describe("planRoom (stored-games cap)", () => {
  it("lets everything in while under the cap", () => {
    expect(planRoom(100, 50, 200, 1000)).toEqual({ purgeArchived: 0, accept: 200 });
  });

  it("deletes archived games before turning new ones away", () => {
    expect(planRoom(950, 300, 200, 1000)).toEqual({ purgeArchived: 150, accept: 200 });
  });

  it("takes only what fits once the archive is used up", () => {
    expect(planRoom(950, 20, 200, 1000)).toEqual({ purgeArchived: 20, accept: 70 });
  });

  it("accepts nothing at the cap with no archive left", () => {
    expect(planRoom(1000, 0, 50, 1000)).toEqual({ purgeArchived: 0, accept: 0 });
  });

  it("never goes negative when a user is already over the cap", () => {
    expect(planRoom(1200, 0, 10, 1000)).toEqual({ purgeArchived: 0, accept: 0 });
  });

  it("caps at 4,000 by default: two full imports plus room to sync", () => {
    expect(MAX_STORED_GAMES).toBe(4000);
    expect(planRoom(0, 0, 1500).accept).toBe(1500);
    expect(planRoom(3000, 0, 1500).accept).toBe(1000);
  });
});

describe("newestGames", () => {
  const g = (s: string | null) => ({ playedAt: s ? d(s) : null, id: s });

  it("keeps the most recent games when only some fit", () => {
    const kept = newestGames([g("2026-01-01"), g("2026-03-01"), g(null), g("2026-02-01")], 2);
    expect(kept.map((x) => x.id)).toEqual(["2026-03-01", "2026-02-01"]);
  });

  it("returns the input untouched when everything fits", () => {
    const all = [g("2026-01-01")];
    expect(newestGames(all, 5)).toBe(all);
  });

  it("returns nothing for no room", () => {
    expect(newestGames([g("2026-01-01")], 0)).toEqual([]);
  });
});
