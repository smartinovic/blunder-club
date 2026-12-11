import { describe, expect, it } from "vitest";
import { RECENT_SAMPLE, pickPrimaryTimeClass } from "@/lib/aggregates";

// Newest-first, as computeAggregates supplies it.
const games = (...runs: [string, number][]) =>
  runs.flatMap(([timeClass, n]) => Array.from({ length: n }, () => ({ timeClass })));

describe("pickPrimaryTimeClass", () => {
  it("follows recent play, not a bigger archive of an abandoned format", () => {
    // The real regression: 184 rapid vs 242 blitz all-time, but every recent
    // game is rapid because the player moved to rapid months ago.
    const analyzed = games(["rapid", 184], ["blitz", 242]);
    expect(pickPrimaryTimeClass(analyzed, null)).toBe("rapid");
  });

  it("still picks the format with the larger archive when play is mixed", () => {
    // Recent play is genuinely mostly blitz here.
    const analyzed = games(["blitz", 40], ["rapid", 10], ["blitz", 200]);
    expect(pickPrimaryTimeClass(analyzed, null)).toBe("blitz");
  });

  it("an explicit preference always wins over inference", () => {
    const analyzed = games(["rapid", 100], ["blitz", 5]);
    expect(pickPrimaryTimeClass(analyzed, "blitz")).toBe("blitz");
  });

  it("ignores a preference for a format with no analyzed games", () => {
    const analyzed = games(["rapid", 30]);
    expect(pickPrimaryTimeClass(analyzed, "bullet")).toBe("rapid");
  });

  it("breaks a recent-sample tie by the larger overall history", () => {
    const half = RECENT_SAMPLE / 2;
    // Perfectly alternating recent games, but far more blitz overall.
    const recent = Array.from({ length: RECENT_SAMPLE }, (_, i) => ({
      timeClass: i % 2 === 0 ? "rapid" : "blitz",
    }));
    const analyzed = [...recent, ...games(["blitz", 100])];
    expect(recent.filter((g) => g.timeClass === "rapid")).toHaveLength(half);
    expect(pickPrimaryTimeClass(analyzed, null)).toBe("blitz");
  });

  it("buckets missing time classes as 'other' and handles no games", () => {
    expect(pickPrimaryTimeClass([{ timeClass: null }], null)).toBe("other");
    expect(pickPrimaryTimeClass([], null)).toBeNull();
    expect(pickPrimaryTimeClass([], "rapid")).toBeNull();
  });

  it("only the most recent games count toward the inference", () => {
    // One more rapid than blitz inside the sample window; everything older
    // is blitz. Recency must decide.
    const analyzed = [
      ...games(["rapid", RECENT_SAMPLE / 2 + 1]),
      ...games(["blitz", RECENT_SAMPLE / 2 - 1]),
      ...games(["blitz", 500]),
    ];
    expect(pickPrimaryTimeClass(analyzed, null)).toBe("rapid");
  });
});
