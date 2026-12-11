import { describe, expect, it } from "vitest";
import { computeStreak } from "@/lib/streak";
import { FUNDAMENTAL_INTERVALS, nextFundamental } from "@/lib/srs";

describe("computeStreak", () => {
  it("counts consecutive days ending today", () => {
    expect(computeStreak(["2026-08-23", "2026-08-22", "2026-08-21"], "2026-08-23")).toBe(3);
  });

  it("survives today being untrained — the day isn't over", () => {
    expect(computeStreak(["2026-08-22", "2026-08-21"], "2026-08-23")).toBe(2);
  });

  it("breaks once a full day was missed", () => {
    expect(computeStreak(["2026-08-21", "2026-08-20"], "2026-08-23")).toBe(0);
  });

  it("ignores gaps further back", () => {
    expect(
      computeStreak(["2026-08-23", "2026-08-22", "2026-08-19", "2026-08-18"], "2026-08-23"),
    ).toBe(2);
  });

  it("handles month and year boundaries", () => {
    expect(computeStreak(["2026-09-01", "2026-08-31", "2026-08-30"], "2026-09-01")).toBe(3);
    expect(computeStreak(["2027-01-01", "2026-12-31"], "2027-01-01")).toBe(2);
  });

  it("handles no training at all", () => {
    expect(computeStreak([], "2026-08-23")).toBe(0);
  });

  it("is not confused by duplicate days", () => {
    expect(computeStreak(["2026-08-23", "2026-08-23", "2026-08-22"], "2026-08-23")).toBe(2);
  });
});

describe("nextFundamental", () => {
  it("walks the re-verification ladder and secures at the end", () => {
    let state: { reps: number; lapses: number } | null = null;
    const seen: (number | null)[] = [];
    for (let i = 0; i < FUNDAMENTAL_INTERVALS.length + 1; i++) {
      const next = nextFundamental(state, true);
      seen.push(next.dueInDays);
      state = { reps: next.reps, lapses: next.lapses };
    }
    expect(seen).toEqual([7, 21, 60, null]);
    expect(nextFundamental(state, true).secured).toBe(true);
  });

  it("demotes one rung on a failed re-verification instead of erasing it", () => {
    const next = nextFundamental({ reps: 3, lapses: 0 }, false);
    expect(next.reps).toBe(2);
    expect(next.lapses).toBe(1);
    expect(next.dueInDays).toBe(1);
    expect(next.secured).toBe(false);
    // Recovery resumes at the rung it fell back to, not from scratch.
    expect(nextFundamental(next, true).dueInDays).toBe(FUNDAMENTAL_INTERVALS[2]);
  });

  it("does not go below the first rung", () => {
    expect(nextFundamental({ reps: 0, lapses: 5 }, false).reps).toBe(0);
  });
});
