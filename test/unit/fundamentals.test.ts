import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import {
  FUNDAMENTAL_METHOD,
  FUNDAMENTALS,
  GROUP_ORDER,
  decisiveWin,
  recommendedFor,
} from "@/lib/fundamentals";

// A model line that does not actually play out is worse than no model line:
// the player follows it, the board disagrees, and the lesson is lost. These
// tests replay every taught line against chess.js so that can never ship.

describe("fundamentals curriculum", () => {
  it("has unique ids and a group the UI knows how to order", () => {
    const ids = FUNDAMENTALS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of FUNDAMENTALS) expect(GROUP_ORDER).toContain(p.group);
  });

  it("gives every group at least one position", () => {
    for (const group of GROUP_ORDER) {
      expect(
        FUNDAMENTALS.some((p) => p.group === group),
        `${group} has no positions`,
      ).toBe(true);
    }
  });

  it("starts every position on the player's own move", () => {
    for (const p of FUNDAMENTALS) {
      const turn = new Chess(p.fen).turn() === "w" ? "white" : "black";
      expect(turn, `${p.id} starts on the wrong side's move`).toBe(p.userColor);
    }
  });

  it("recommends by a sane rating band", () => {
    for (const p of FUNDAMENTALS) {
      expect(p.minRating, `${p.id}`).toBeLessThan(p.maxRating);
      expect(p.moveBudget, `${p.id}`).toBeGreaterThan(0);
    }
    // An unrated player still gets a starting curriculum.
    expect(recommendedFor(null).size).toBeGreaterThan(0);
  });
});

describe("fundamentals method lines", () => {
  it("teaches a method for every position", () => {
    for (const p of FUNDAMENTALS) {
      const method = FUNDAMENTAL_METHOD[p.id];
      expect(method, `${p.id} has no method`).toBeDefined();
      expect(method.steps.length, `${p.id} steps`).toBeGreaterThanOrEqual(3);
      expect(method.line.length, `${p.id} line`).toBeGreaterThan(1);
    }
  });

  it("names only positions that exist", () => {
    const ids = new Set(FUNDAMENTALS.map((p) => p.id));
    for (const id of Object.keys(FUNDAMENTAL_METHOD)) expect(ids).toContain(id);
  });

  it("replays legally, within budget, and never loses", () => {
    for (const p of FUNDAMENTALS) {
      const chess = new Chess(p.fen);
      let userMoves = 0;
      for (const [ply, san] of FUNDAMENTAL_METHOD[p.id].line.entries()) {
        const mover = chess.turn() === "w" ? "white" : "black";
        expect(
          () => chess.move(san),
          `${p.id}: ${san} is illegal at ply ${ply}`,
        ).not.toThrow();
        if (mover === p.userColor) userMoves++;
      }
      // The line has to be playable inside the budget the drill enforces,
      // otherwise following it perfectly still fails the position.
      expect(userMoves, `${p.id} model line exceeds its move budget`).toBeLessThanOrEqual(
        p.moveBudget,
      );
      // Whatever the goal, the model line must never end with the player mated.
      const playerMated = chess.isCheckmate() && (chess.turn() === "w" ? "white" : "black") === p.userColor;
      expect(playerMated, `${p.id} model line ends in the player being mated`).toBe(false);
    }
  });

  it("ends a 'win' line with the win still on and a 'draw' line unbeaten", () => {
    for (const p of FUNDAMENTALS) {
      const chess = new Chess(p.fen);
      for (const san of FUNDAMENTAL_METHOD[p.id].line) chess.move(san);
      if (p.goal === "win") {
        // Winning technique that peters out into a draw is not technique.
        expect(chess.isDraw() || chess.isStalemate(), `${p.id} model line draws`).toBe(false);
      }
      if (p.goal === "draw") {
        expect(chess.isCheckmate(), `${p.id} defensive line ends in mate`).toBe(false);
      }
    }
  });
});

describe("finishing a winning technique", () => {
  const lucena = FUNDAMENTALS.find((p) => p.id === "lucena")!;
  const kp = FUNDAMENTALS.find((p) => p.id === "kp-opposition-win")!;

  it("is not satisfied by the starting position", () => {
    for (const p of FUNDAMENTALS.filter((f) => f.winWhen === "decisive")) {
      expect(decisiveWin(p.fen, p.fen, p.userColor), `${p.id}`).toBeNull();
    }
  });

  it("ends Lucena when the defending rook is gone, however it went", () => {
    // The bridge finish: the rook is given up for the pawn.
    expect(decisiveWin(lucena.fen, "8/1P6/8/8/1K6/8/8/8 w - - 0 1", "white")).toBe("defender-gone");
    // The other winning path: the pawn queens, the rook takes, the king recaptures.
    expect(decisiveWin(lucena.fen, "1K6/8/8/8/3R4/8/8/8 w - - 0 1", "white")).toBe("defender-gone");
  });

  it("does not end Lucena while the rook is still defending", () => {
    // Mid-technique: the king is out and the bridge is built, but nothing is won.
    expect(decisiveWin(lucena.fen, "8/1P6/2K5/8/3R4/8/r7/8 w - - 0 1", "white")).toBeNull();
  });

  it("ends the opposition win the moment the pawn queens", () => {
    expect(decisiveWin(kp.fen, "4Q3/8/8/8/3k4/8/8/4K3 w - - 0 1", "white")).toBe("promoted");
    expect(decisiveWin(kp.fen, "4k3/4P3/4K3/8/8/8/8/8 w - - 0 1", "white")).toBeNull();
  });

  it("never reports a bare defender when they started bare", () => {
    // Otherwise king-and-pawn would be "won" before a single move: the
    // defender has no pieces in the starting position either.
    expect(decisiveWin(kp.fen, kp.fen, "white")).toBeNull();
    expect(decisiveWin(kp.fen, "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", "white")).toBeNull();
  });

  it("only marks positions that are actually won this way", () => {
    for (const p of FUNDAMENTALS.filter((f) => f.winWhen === "decisive")) {
      expect(p.goal, `${p.id} declares a finish for a non-win goal`).toBe("win");
    }
  });

  it("reaches the finish inside the move budget on the taught line", () => {
    for (const p of FUNDAMENTALS.filter((f) => f.winWhen === "decisive")) {
      const chess = new Chess(p.fen);
      let userMoves = 0;
      let finishedOn: number | null = null;
      for (const san of FUNDAMENTAL_METHOD[p.id].line) {
        const mover = chess.turn() === "w" ? "white" : "black";
        chess.move(san);
        if (mover === p.userColor) userMoves++;
        if (finishedOn === null && decisiveWin(p.fen, chess.fen(), p.userColor)) finishedOn = userMoves;
      }
      expect(finishedOn, `${p.id} model line never reaches a decisive win`).not.toBeNull();
      expect(finishedOn!, `${p.id} needs more moves than its budget`).toBeLessThanOrEqual(
        p.moveBudget,
      );
    }
  });
});
