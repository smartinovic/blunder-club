import { describe, expect, it } from "vitest";
import { SRS_INTERVALS, nextSrs } from "@/lib/srs";

describe("nextSrs", () => {
  it("walks the full interval ladder on consecutive successes", () => {
    let state: { reps: number; lapses: number; retired: boolean } | null = null;
    const seen: (number | null)[] = [];
    for (let i = 0; i < SRS_INTERVALS.length + 1; i++) {
      const next = nextSrs(state, true);
      seen.push(next.dueInDays);
      state = { reps: next.reps, lapses: next.lapses, retired: next.retired };
    }
    expect(seen).toEqual([1, 3, 7, 21, 60, null]);
    expect(state!.retired).toBe(true);
  });

  it("does not retire after only two correct answers", () => {
    const first = nextSrs(null, true);
    const second = nextSrs(first, true);
    expect(second.retired).toBe(false);
    expect(second.dueInDays).toBe(3);
  });

  it("a lapse sets back two steps instead of erasing history", () => {
    const state = { reps: 4, lapses: 0, retired: false };
    const next = nextSrs(state, false);
    expect(next.reps).toBe(2);
    expect(next.lapses).toBe(1);
    expect(next.dueInDays).toBe(1);
    expect(next.retired).toBe(false);
    // Recovery resumes mid-ladder, not from scratch.
    const recovered = nextSrs(next, true);
    expect(recovered.dueInDays).toBe(SRS_INTERVALS[2]);
  });

  it("a lapse at the bottom stays at the bottom", () => {
    const next = nextSrs({ reps: 1, lapses: 3, retired: false }, false);
    expect(next.reps).toBe(0);
    expect(next.lapses).toBe(4);
  });

  it("retired puzzles stay retired regardless of the result", () => {
    const retired = { reps: 6, lapses: 1, retired: true };
    expect(nextSrs(retired, true).retired).toBe(true);
    expect(nextSrs(retired, false).retired).toBe(true);
    expect(nextSrs(retired, false).dueInDays).toBe(null);
  });
});
