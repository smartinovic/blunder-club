import { describe, expect, it } from "vitest";
import { evaluateTargets, type ObservedGame } from "@/lib/progress";
import type { PlanTarget } from "@/lib/plan";

const TARGETS: PlanTarget[] = [
  { key: "blunders_per_game", metric: "Blunders per game (rapid)", current: "1.5", goal: "1.1" },
  { key: "snap_share", metric: "Snap-move share of blunders", current: "30%", goal: "15%" },
  { key: "cadence", metric: "Review cadence", current: "—", goal: "every ~20 games" },
];

const GENERATED = new Date("2026-08-01T00:00:00Z");

function game(daysAfter: number, over: Partial<ObservedGame> = {}): ObservedGame {
  return {
    timeClass: "rapid",
    playedAt: new Date(GENERATED.getTime() + daysAfter * 86400000),
    stats: { count: 1, snap: 0, give: 0 },
    ...over,
  };
}

describe("evaluateTargets", () => {
  it("is pending until enough post-plan games exist — never judged on the plan's own data", () => {
    // Plenty of games BEFORE the plan, only 3 after.
    const games = [
      ...Array.from({ length: 30 }, () => game(-5)),
      ...Array.from({ length: 3 }, () => game(2)),
    ];
    const out = evaluateTargets(TARGETS, "rapid", GENERATED, games);
    expect(out).toHaveLength(2); // cadence skipped
    for (const t of out) {
      expect(t.pending).toBe(true);
      expect(t.gamesSince).toBe(3);
      expect(t.now).toBe("—");
      expect(t.onTrack).toBe(false);
    }
  });

  it("judges on post-plan games in the plan's time control only", () => {
    const games = [
      // 12 rapid games after the plan, 1.0 blunders/game, no snaps.
      ...Array.from({ length: 12 }, () => game(3)),
      // Blitz games after the plan must not count.
      ...Array.from({ length: 20 }, () => game(3, { timeClass: "blitz", stats: { count: 5, snap: 5, give: 0 } })),
    ];
    const out = evaluateTargets(TARGETS, "rapid", GENERATED, games);
    const bpg = out.find((t) => t.key === "blunders_per_game")!;
    expect(bpg.pending).toBe(false);
    expect(bpg.gamesSince).toBe(12);
    expect(bpg.now).toBe("1");
    expect(bpg.onTrack).toBe(true); // 1.0 <= 1.1
    const snap = out.find((t) => t.key === "snap_share")!;
    expect(snap.now).toBe("0%");
    expect(snap.onTrack).toBe(true);
  });

  it("marks a missed goal as not on track", () => {
    const games = Array.from({ length: 15 }, () =>
      game(1, { stats: { count: 2, snap: 2, give: 0 } }),
    );
    const out = evaluateTargets(TARGETS, "rapid", GENERATED, games);
    const bpg = out.find((t) => t.key === "blunders_per_game")!;
    expect(bpg.now).toBe("2");
    expect(bpg.onTrack).toBe(false);
    const snap = out.find((t) => t.key === "snap_share")!;
    expect(snap.now).toBe("100%");
    expect(snap.onTrack).toBe(false);
  });

  it("share targets stay pending on a tiny blunder denominator, per-game does not", () => {
    // 12 clean post-plan games: 0 blunders. "0% snap share" would be a
    // statement about nothing — but 0 blunders/game is a real measurement.
    const games = Array.from({ length: 12 }, () =>
      game(1, { stats: { count: 0, snap: 0, give: 0 } }),
    );
    const out = evaluateTargets(TARGETS, "rapid", GENERATED, games);
    const bpg = out.find((t) => t.key === "blunders_per_game")!;
    expect(bpg.pending).toBe(false);
    expect(bpg.now).toBe("0");
    expect(bpg.onTrack).toBe(true);
    const snap = out.find((t) => t.key === "snap_share")!;
    expect(snap.pending).toBe(true);
    expect(snap.now).toBe("—");
  });

  it("falls back to metric-name prefixes for old plans without keys", () => {
    const legacy = [
      { metric: "Blunders per game", current: "1.5", goal: "1.1" },
      { metric: "Review cadence", current: "—", goal: "every ~20 games" },
    ] as PlanTarget[];
    const games = Array.from({ length: 12 }, () => game(1));
    const out = evaluateTargets(legacy, "rapid", GENERATED, games);
    expect(out).toHaveLength(1);
    expect(out[0].key).toBe("blunders_per_game");
  });
});
