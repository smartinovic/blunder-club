import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import { analyzeGame } from "@/lib/analysis/analyzer";
import type { Engine, EngineEval } from "@/lib/analysis/engine";
import type { GameForAnalysis } from "@/lib/types";

/**
 * Scripted engine: returns a fixed White-POV eval per FEN and the first legal
 * move as its PV, so blunders land exactly where the test puts them.
 */
function fakeEngine(cpByFen: Map<string, number>): Engine {
  return {
    analyse: async (fen: string): Promise<EngineEval> => {
      const board = new Chess(fen);
      const first = board.moves({ verbose: true })[0];
      return {
        cpWhite: cpByFen.get(fen) ?? 0,
        mate: null,
        pv: first ? [first.lan] : [],
      };
    },
  } as unknown as Engine;
}

// 10+5 game. White's clock: 598 after move 1; 593 after move 2 (10s of real
// thought: 5s off the clock + the 5s increment); 595 after move 3 (3s of
// real thought). Snap threshold at this base time is 5s.
const PGN = `[Event "Test"]
[Site "?"]
[Date "2026.08.22"]
[White "user"]
[Black "opp"]
[Result "*"]
[TimeControl "600+5"]

1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. Nf3 {[%clk 0:09:53]} Nc6 {[%clk 0:09:55]} 3. Bc4 {[%clk 0:09:55]} Nf6 {[%clk 0:09:50]} *`;

function buildGame(): { game: GameForAnalysis; cpByFen: Map<string, number> } {
  const chess = new Chess();
  chess.loadPgn(PGN);
  const moves = chess.history({ verbose: true });
  const cpByFen = new Map<string, number>();
  // Start and after-ply evals (White POV). Blunders on White's 2nd and 3rd
  // moves: +100 before, -300 after (400cp loss each).
  cpByFen.set(moves[0].before, 100);
  const afterEvals = [100, 100, -300, 100, -300, -300];
  moves.forEach((m, i) => cpByFen.set(m.after, afterEvals[i]));
  return {
    game: { id: "g1", pgn: PGN, color: "white", timeControl: "600+5", url: null },
    cpByFen,
  };
}

describe("analyzeGame", () => {
  it("detects the scripted blunders with correct cp accounting", async () => {
    const { game, cpByFen } = buildGame();
    const result = await analyzeGame(game, fakeEngine(cpByFen));
    expect(result.moveCount).toBe(6);
    expect(result.blunders).toHaveLength(2);
    for (const b of result.blunders) {
      expect(b.evalBefore).toBe(100);
      expect(b.evalAfter).toBe(-300);
      expect(b.cpLoss).toBe(400);
      expect(b.severity).toBe("losing");
      expect(b.phase).toBe("opening");
    }
  });

  it("does not tag a real 10-second think as a snap move (increment counted once)", async () => {
    const { game, cpByFen } = buildGame();
    const result = await analyzeGame(game, fakeEngine(cpByFen));
    const secondMove = result.blunders.find((b) => b.ply === 2)!;
    // 10s of real thought in a 10+5 game: clock delta 5s + increment 5s.
    expect(secondMove.timeSpent).toBe(10);
    expect(secondMove.tags).not.toContain("snap_move");
  });

  it("tags a genuine 3-second move as a snap move", async () => {
    const { game, cpByFen } = buildGame();
    const result = await analyzeGame(game, fakeEngine(cpByFen));
    const thirdMove = result.blunders.find((b) => b.ply === 4)!;
    expect(thirdMove.timeSpent).toBe(3);
    expect(thirdMove.tags).toContain("snap_move");
  });

  it("records the actually played move and a legal best move", async () => {
    const { game, cpByFen } = buildGame();
    const result = await analyzeGame(game, fakeEngine(cpByFen));
    const b = result.blunders.find((x) => x.ply === 2)!;
    expect(b.playedSan).toBe("Nf3");
    const board = new Chess(b.fen);
    const legal = board
      .moves({ verbose: true })
      .some((m) => m.from === b.bestUci.slice(0, 2) && m.to === b.bestUci.slice(2, 4));
    expect(legal).toBe(true);
  });
});
