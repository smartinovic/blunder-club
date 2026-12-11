import { describe, expect, it } from "vitest";
import { countMaterial, matchFundamentals, MATCHABLE_POSITION_IDS } from "@/lib/fundamentals-match";
import { FUNDAMENTALS } from "@/lib/fundamentals";

const ids = (fen: string, color: "white" | "black") =>
  matchFundamentals(fen, color).map((m) => m.positionId);
const kinds = (fen: string, color: "white" | "black") =>
  Object.fromEntries(matchFundamentals(fen, color).map((m) => [m.positionId, m.kind]));

describe("countMaterial", () => {
  it("counts by side and ignores kings", () => {
    const { white, black } = countMaterial("4k3/pp6/8/8/8/8/1P6/R3K3 w - - 0 1");
    expect(white).toEqual({ p: 1, n: 0, b: 0, r: 1, q: 0 });
    expect(black).toEqual({ p: 2, n: 0, b: 0, r: 0, q: 0 });
  });
});

describe("matchFundamentals — exact structures", () => {
  it("recognises each matchable curriculum position from its own FEN", () => {
    // The strongest guarantee: every endgame taught here matches itself exactly.
    for (const p of FUNDAMENTALS.filter((f) => MATCHABLE_POSITION_IDS.has(f.id))) {
      const matched = matchFundamentals(p.fen, p.userColor);
      expect(matched.map((m) => m.positionId), `${p.id} should match itself`).toContain(p.id);
      expect(matched.every((m) => m.kind === "exact")).toBe(true);
    }
  });

  it("stays silent on positions with no material signature", () => {
    // Attacking, defending and imbalance positions are about where the pieces
    // stand. Naming one from a blunder's material would be a guess, so the
    // matcher declines rather than over-claiming.
    for (const p of FUNDAMENTALS.filter((f) => !MATCHABLE_POSITION_IDS.has(f.id))) {
      expect(matchFundamentals(p.fen, p.userColor), `${p.id} should not be prescribed`).toEqual([]);
    }
  });

  it("only ever names positions that exist in the curriculum", () => {
    const known = new Set(FUNDAMENTALS.map((p) => p.id));
    for (const id of MATCHABLE_POSITION_IDS) expect(known).toContain(id);
  });

  it("distinguishes attacker from defender in K+P vs K", () => {
    const fen = "4k3/8/8/4K3/4P3/8/8/8 w - - 0 1";
    expect(ids(fen, "white")).toEqual(["kp-opposition-win"]);
    expect(ids(fen, "black")).toEqual(["kp-opposition-draw", "square-rule"]);
  });

  it("distinguishes Lucena from Philidor by who has the pawn", () => {
    const fen = "1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1";
    expect(ids(fen, "white")).toEqual(["lucena"]);
    expect(ids(fen, "black")).toEqual(["philidor"]);
  });

  it("picks the right mating technique for the material left", () => {
    expect(ids("8/8/8/4k3/8/8/R7/1R2K3 w - - 0 1", "white")).toEqual(["mate-two-rooks"]);
    expect(ids("8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1", "white")).toEqual(["mate-queen"]);
    expect(ids("8/8/8/4k3/8/8/3R4/4K3 w - - 0 1", "white")).toEqual(["mate-rook"]);
  });
});

describe("matchFundamentals — families", () => {
  it("treats a rook ending with pawns as Lucena/Philidor territory", () => {
    // R+2P vs R+P: not a textbook position, but these techniques decide it.
    const fen = "8/5pk1/8/8/8/6K1/4RP2/4r3 w - - 0 1";
    expect(kinds(fen, "white")).toEqual({ lucena: "family", philidor: "family" });
  });

  it("treats a pure king-and-pawn ending as opposition territory", () => {
    const fen = "8/5pk1/8/8/8/6K1/5P2/8 w - - 0 1";
    const k = kinds(fen, "white");
    expect(k["kp-opposition-win"]).toBe("family");
    expect(k["square-rule"]).toBe("family");
  });

  it("stays quiet when minor pieces or queens are still on", () => {
    expect(ids("8/5pk1/8/8/8/6KB/4RP2/4r3 w - - 0 1", "white")).toEqual([]);
    expect(ids("8/5pk1/8/8/8/6K1/4QP2/4q3 w - - 0 1", "white")).toEqual([]);
  });

  it("stays quiet in a middlegame-weight pawn count", () => {
    expect(ids("8/pppppk2/8/8/8/5K2/PPPPP3/8 w - - 0 1", "white")).toEqual([]);
  });

  it("stays quiet in a position with no pawns and no rooks", () => {
    expect(ids("8/8/8/4k3/8/8/8/4K3 w - - 0 1", "white")).toEqual([]);
  });
});
