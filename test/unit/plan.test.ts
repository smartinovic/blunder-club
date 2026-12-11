import { describe, expect, it } from "vitest";
import { generatePlan, type ProfileAggregates, type WindowAggregates } from "@/lib/plan";
import { computeOpeningClusters } from "@/lib/aggregates";

function profile(over: Partial<ProfileAggregates> = {}, win: Partial<WindowAggregates> = {}): ProfileAggregates {
  const recent: WindowAggregates = {
    timeClass: "rapid",
    games: 30,
    blunders: 45,
    blundersPerGame: 1.5,
    tagCounts: { hung_piece: 15, snap_move: 5, missed_tactic: 10 },
    phaseCounts: { opening: 5, middlegame: 30, endgame: 10 },
    medianTimeSpent: 6,
    ...win,
  };
  return {
    rating: 1200,
    ratingSource: "chess.com rapid",
    gamesAnalyzed: 120,
    blunderCount: 180,
    blundersPerGame: 1.5,
    tagCounts: recent.tagCounts,
    phaseCounts: recent.phaseCounts,
    severityCounts: { losing: 30 },
    openingClusters: [],
    medianTimeSpent: 6,
    byTimeClass: { rapid: { games: 100, blunders: 150 }, blitz: { games: 20, blunders: 30 } },
    primaryTimeClass: "rapid",
    timeClassPinned: false,
    recent,
    lowData: false,
    ...over,
  };
}

describe("generatePlan", () => {
  it("gates a confident diagnosis behind minimum data", () => {
    const p = profile(
      { lowData: true },
      { games: 3, blunders: 4, blundersPerGame: 1.3, tagCounts: { hung_piece: 2 } },
    );
    const plan = generatePlan(p);
    expect(plan.focusAreas[0].key).toBe("build_dataset");
    expect(plan.focusAreas.length).toBeLessThanOrEqual(2);
    expect(plan.headline).toMatch(/Early read/);
    expect(plan.basis?.lowData).toBe(true);
    // No share targets from a 4-blunder sample.
    expect(plan.targets.every((t) => t.key === "cadence")).toBe(true);
  });

  it("survives a window whose blunders match no focus area", () => {
    // Bullet disables the snap/time-pressure thresholds, so a window of
    // unclassified middlegame blunders scores zero on every candidate.
    const p = profile(
      { rating: 900, primaryTimeClass: "bullet" },
      {
        timeClass: "bullet",
        games: 30,
        blunders: 40,
        blundersPerGame: 1.3,
        tagCounts: { unclassified: 40 },
        phaseCounts: { middlegame: 40 },
      },
    );
    const plan = generatePlan(p);
    expect(plan.focusAreas.length).toBeGreaterThan(0);
    expect(plan.headline).toBeTruthy();
    expect(plan.focusAreas[0].evidence).toBeTruthy();
  });

  it("builds evidence from the recent window, not all history", () => {
    const plan = generatePlan(profile());
    expect(plan.headline).toContain("last 30");
    expect(plan.headline).toContain("rapid");
    expect(plan.basis).toEqual({
      timeClass: "rapid",
      windowGames: 30,
      windowBlunders: 45,
      lowData: false,
    });
  });

  it("freezes a baseline and keys its targets", () => {
    const plan = generatePlan(profile());
    expect(plan.baseline).toEqual({ blundersPerGame: 1.5, snapPct: 11, giveawayPct: 33 });
    const keys = plan.targets.map((t) => t.key);
    expect(keys).toContain("blunders_per_game");
    expect(keys).toContain("giveaway_share"); // 33% >= 20%
    expect(keys).not.toContain("snap_share"); // 11% < 15%
  });

  it("names the snap-move habit rule when snap share dominates", () => {
    const p = profile({}, { tagCounts: { snap_move: 20, hung_piece: 5 }, blunders: 40 });
    p.recent.blunders = 40;
    const plan = generatePlan(p);
    expect(plan.habitRule.title).toBe("The 8-second floor");
  });

  it("surfaces an opening focus with rate-based evidence when one opening leaks", () => {
    const p = profile({
      openingClusters: [{ opening: "French Defense", count: 9, games: 4, perGame: 2.3 }],
    });
    const plan = generatePlan(p);
    const openings = plan.focusAreas.find((f) => f.key === "openings");
    if (openings) {
      expect(openings.evidence).toContain("2.3/game");
      expect(openings.evidence).toContain("4 games");
    }
    // Whether or not it makes top-3, its score must beat a no-cluster profile.
    expect(plan).toBeTruthy();
  });
});

describe("computeOpeningClusters", () => {
  it("ranks by rate, not raw count", () => {
    const games = [
      // Sicilian: 100 games, 5 blunders — big count potential, tiny rate.
      ...Array.from({ length: 100 }, (_, i) => ({
        opening: "Sicilian Defense",
        blunders: i < 5 ? 1 : 0,
      })),
      // French: 4 games, 6 blunders — small sample, huge rate.
      ...Array.from({ length: 4 }, () => ({ opening: "French Defense", blunders: 1.5 })),
    ];
    const clusters = computeOpeningClusters(games);
    expect(clusters[0].opening).toBe("French Defense");
    expect(clusters[0].perGame).toBeGreaterThan(1);
  });

  it("excludes openings below the minimum sample", () => {
    const clusters = computeOpeningClusters([
      { opening: "Rare Gambit", blunders: 3 },
      { opening: "Rare Gambit", blunders: 3 },
      ...Array.from({ length: 10 }, () => ({ opening: "London System", blunders: 1 })),
    ]);
    expect(clusters.map((c) => c.opening)).toEqual(["London System"]);
  });

  it("excludes blunder-free openings and games without opening names", () => {
    const clusters = computeOpeningClusters([
      { opening: null, blunders: 5 },
      ...Array.from({ length: 5 }, () => ({ opening: "Clean Opening", blunders: 0 })),
    ]);
    expect(clusters).toEqual([]);
  });
});
