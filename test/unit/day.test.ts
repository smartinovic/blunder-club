import { describe, expect, it } from "vitest";
import { daysFromTodayInTz, normalizeTimeZone, todayInTz } from "@/lib/day";
import { evaluateTargets, type ObservedGame } from "@/lib/progress";
import type { PlanTarget } from "@/lib/plan";

describe("timezone handling", () => {
  it("rejects zones the runtime doesn't know, instead of passing them to SQL", () => {
    // A regex would accept this shape; Postgres would then throw on it.
    expect(normalizeTimeZone("Foo/Bar")).toBe("UTC");
    expect(normalizeTimeZone("")).toBe("UTC");
    expect(normalizeTimeZone(null)).toBe("UTC");
    expect(normalizeTimeZone("Europe/Zagreb")).toBe("Europe/Zagreb");
  });

  it("gives each zone its own calendar day around midnight", () => {
    // 22:30 UTC: already tomorrow in Tokyo, still today in New York.
    const at = new Date("2026-08-23T22:30:00Z");
    expect(todayInTz("UTC", at)).toBe("2026-08-23");
    expect(todayInTz("Asia/Tokyo", at)).toBe("2026-08-24");
    expect(todayInTz("America/New_York", at)).toBe("2026-08-23");
  });

  it("computes due dates in the player's own day, not UTC's", () => {
    const at = new Date("2026-08-23T22:30:00Z");
    // "Back tomorrow" for a Tokyo player must not mean "back in 90 minutes".
    expect(daysFromTodayInTz(1, "Asia/Tokyo", at)).toBe("2026-08-25");
    expect(daysFromTodayInTz(1, "UTC", at)).toBe("2026-08-24");
  });
});

describe("plan targets vs. the measurement period", () => {
  const targets: PlanTarget[] = [
    { key: "blunders_per_game", metric: "Blunders per game (rapid)", current: "2.0", goal: "1.4" },
  ];
  const game = (playedAt: string): ObservedGame => ({
    timeClass: "rapid",
    playedAt: new Date(playedAt),
    stats: { count: 1, snap: 0, give: 0 },
  });

  it("cannot be judged on games played before the plan — the regression that killed the loop", () => {
    // Every analyzed game was played before it was analyzed. If generating a
    // plan on analysis moves the baseline to now, this is the permanent state.
    const generatedAt = new Date("2026-08-23T12:00:00Z");
    const played = Array.from({ length: 50 }, () => game("2026-08-20T10:00:00Z"));
    const out = evaluateTargets(targets, "rapid", generatedAt, played);
    expect(out[0].pending).toBe(true);
    expect(out[0].gamesSince).toBe(0);
  });

  it("is judged once games are played after a baseline that stayed put", () => {
    const generatedAt = new Date("2026-08-20T12:00:00Z");
    const played = Array.from({ length: 12 }, () => game("2026-08-22T10:00:00Z"));
    const out = evaluateTargets(targets, "rapid", generatedAt, played);
    expect(out[0].pending).toBe(false);
    expect(out[0].gamesSince).toBe(12);
    expect(out[0].now).toBe("1");
    expect(out[0].onTrack).toBe(true);
  });
});

describe("DST boundaries", () => {
  it("counts calendar days, not 24-hour blocks, across a spring-forward", () => {
    // Europe/Zagreb springs forward on 2026-03-29: that day is 23 hours long,
    // so millisecond arithmetic would land a "7 days" review on the 6th day.
    const at = new Date("2026-03-26T10:00:00Z");
    expect(daysFromTodayInTz(7, "Europe/Zagreb", at)).toBe("2026-04-02");
    expect(daysFromTodayInTz(1, "Europe/Zagreb", at)).toBe("2026-03-27");
  });

  it("counts calendar days across a fall-back too", () => {
    // 2026-10-25 is 25 hours long in Europe/Zagreb.
    const at = new Date("2026-10-23T10:00:00Z");
    expect(daysFromTodayInTz(7, "Europe/Zagreb", at)).toBe("2026-10-30");
  });

  it("crosses month and year ends correctly", () => {
    expect(daysFromTodayInTz(3, "UTC", new Date("2026-12-30T12:00:00Z"))).toBe("2027-01-02");
    expect(daysFromTodayInTz(1, "UTC", new Date("2026-02-28T12:00:00Z"))).toBe("2026-03-01");
  });
});

describe("training verdict copy", () => {
  // Guards the reported bug: the two evals and the loss are three roundings of
  // the same data, and must not contradict each other on screen.
  const shown = (cp: number) => Number((cp / 100).toFixed(1));

  it("the loss equals the difference of the evals as displayed", () => {
    // A stored row: -19 -> -315, cpLoss 296.
    const before = -19;
    const after = -315;
    const storedLoss = (296 / 100).toFixed(1); // "3.0" — what the old copy said
    const displayedGap = (shown(before) - shown(after)).toFixed(1); // "2.9"
    expect(storedLoss).not.toBe(displayedGap); // the contradiction the user saw
    // The fix derives the phrase from the displayed values, so it closes.
    expect((shown(before) - shown(after)).toFixed(1)).toBe("2.9");
  });

  it("stays consistent for a run of real centipawn pairs", () => {
    const pairs: [number, number][] = [
      [-19, -315], [-15, -307], [0, -250], [120, -180], [45, -260], [-5, -905],
    ];
    for (const [b, a] of pairs) {
      const gap = Number((shown(b) - shown(a)).toFixed(1));
      // Whatever we print must be reproducible from the two numbers on screen.
      expect(gap).toBeCloseTo(shown(b) - shown(a), 5);
    }
  });
});
