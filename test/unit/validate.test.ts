import { describe, expect, it } from "vitest";
import { Chess } from "chess.js";
import {
  validateAnalyzerMeta,
  validateResultShape,
  verifyAgainstGame,
} from "@/lib/analysis/validate";
import {
  ANALYZER_VERSION,
  BLUNDER_CP,
  ENGINE_BUILD,
  ENGINE_NODES,
  type AnalysisResult,
  type BlunderPayload,
} from "@/lib/types";

const PGN = "1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 *";

function validBlunder(): BlunderPayload {
  const chess = new Chess();
  chess.loadPgn(PGN);
  const moves = chess.history({ verbose: true });
  const mv = moves[2]; // White's Nf3
  return {
    ply: 2,
    moveNumber: 2,
    fen: mv.before,
    oppLastMove: "e5",
    oppLastUci: "e7e5",
    playedSan: mv.san,
    playedUci: mv.lan,
    bestSan: "d4",
    bestUci: "d2d4",
    pv: ["d4"],
    evalBefore: 100,
    evalAfter: -300,
    cpLoss: 400,
    mateBefore: null,
    mateAfter: null,
    clockBefore: 598,
    clockAfter: 593,
    timeSpent: 10,
    phase: "opening",
    severity: "losing",
    tags: ["unclassified"],
  };
}

function validResult(): AnalysisResult {
  return { gameId: "11111111-1111-1111-1111-111111111111", moveCount: 6, blunders: [validBlunder()] };
}

const game = { pgn: PGN, color: "white" };

describe("validateResultShape", () => {
  it("accepts a well-formed result", () => {
    expect(validateResultShape(validResult())).toBeNull();
  });

  it("rejects cpLoss that does not match the evals", () => {
    const r = validResult();
    r.blunders[0].cpLoss = 350;
    expect(validateResultShape(r)).toMatch(/cpLoss/);
  });

  it("rejects unknown tags", () => {
    const r = validResult();
    r.blunders[0].tags = ["made_up_tag"];
    expect(validateResultShape(r)).toMatch(/tags/);
  });

  it("rejects a sub-threshold cp loss", () => {
    const r = validResult();
    r.blunders[0].evalAfter = 0;
    r.blunders[0].cpLoss = 100;
    expect(validateResultShape(r)).toMatch(/threshold/);
  });

  it("rejects an unparseable FEN", () => {
    const r = validResult();
    r.blunders[0].fen = "not a fen";
    expect(validateResultShape(r)).toMatch(/fen/);
  });

  it("rejects out-of-range evals", () => {
    const r = validResult();
    r.blunders[0].evalBefore = 5000;
    expect(validateResultShape(r)).toMatch(/evalBefore/);
  });

  it("caps blunders per game", () => {
    const r = validResult();
    r.blunders = Array.from({ length: 61 }, () => validBlunder());
    expect(validateResultShape(r)).toMatch(/too many/);
  });

  it("accepts the analyzer's maximum tag combination", () => {
    const r = validResult();
    // The most tags one blunder can carry (see analyzer.ts tag paths).
    r.blunders[0].tags = [
      "hung_piece",
      "missed_mate",
      "allowed_mate",
      "time_pressure",
      "snap_move",
      "opening",
    ];
    expect(validateResultShape(r)).toBeNull();
  });
});

describe("verifyAgainstGame", () => {
  it("accepts a result that matches the stored PGN", () => {
    expect(verifyAgainstGame(validResult(), game)).toBeNull();
  });

  it("rejects a FEN that is not the position at that ply", () => {
    const r = validResult();
    r.blunders[0].fen = new Chess().fen();
    expect(verifyAgainstGame(r, game)).toMatch(/fen mismatch/);
  });

  it("rejects a ply that belongs to the opponent", () => {
    const r = validResult();
    expect(verifyAgainstGame(r, { pgn: PGN, color: "black" })).toMatch(/not the user's move/);
  });

  it("rejects a fabricated played move", () => {
    const r = validResult();
    r.blunders[0].playedSan = "d4";
    r.blunders[0].playedUci = "d2d4";
    expect(verifyAgainstGame(r, game)).toMatch(/played move mismatch/);
  });

  it("rejects an illegal best move", () => {
    const r = validResult();
    r.blunders[0].bestUci = "a1a8";
    expect(verifyAgainstGame(r, game)).toMatch(/best move illegal/);
  });

  it("rejects a moveCount that disagrees with the PGN", () => {
    const r = validResult();
    r.moveCount = 40;
    expect(verifyAgainstGame(r, game)).toMatch(/moveCount/);
  });

  it("rejects a ply beyond the game", () => {
    const r = validResult();
    r.blunders[0].ply = 900;
    expect(verifyAgainstGame(r, game)).toMatch(/beyond|not the user/);
  });

  it("rejects duplicate plies", () => {
    const r = validResult();
    r.blunders = [validBlunder(), validBlunder()];
    expect(verifyAgainstGame(r, game)).toMatch(/duplicate/);
  });

  it("rejects a bestSan that is not the SAN of bestUci", () => {
    const r = validResult();
    r.blunders[0].bestSan = "Nc3";
    r.blunders[0].pv = [];
    expect(verifyAgainstGame(r, game)).toMatch(/bestSan mismatch/);
  });

  it("rejects an oppLastMove that disagrees with the PGN", () => {
    const r = validResult();
    r.blunders[0].oppLastMove = "c5";
    expect(verifyAgainstGame(r, game)).toMatch(/oppLastMove mismatch/);
  });

  it("rejects a PV that is not a legal line", () => {
    const r = validResult();
    r.blunders[0].pv = ["d4", "Ke1"];
    expect(verifyAgainstGame(r, game)).toMatch(/illegal pv/);
  });

  it("rejects a PV that does not start with the best move", () => {
    const r = validResult();
    r.blunders[0].pv = ["Nc3"];
    expect(verifyAgainstGame(r, game)).toMatch(/pv does not start/);
  });
});

describe("validateAnalyzerMeta", () => {
  const good = {
    version: ANALYZER_VERSION,
    engine: ENGINE_BUILD,
    nodes: ENGINE_NODES,
    blunderCp: BLUNDER_CP,
  };

  it("accepts the current analyzer configuration", () => {
    expect(validateAnalyzerMeta(good)).toBeNull();
  });

  it("rejects a stale analyzer version", () => {
    expect(validateAnalyzerMeta({ ...good, version: 1 })).toMatch(/version/);
  });

  it("rejects a foreign engine or node budget", () => {
    expect(validateAnalyzerMeta({ ...good, engine: "leela" })).toMatch(/engine/);
    expect(validateAnalyzerMeta({ ...good, nodes: 1 })).toMatch(/node/);
  });

  it("rejects missing metadata with a reload-able explanation", () => {
    // A tab running a pre-deploy bundle sends no metadata at all; the reason
    // has to tell the user what to do, not just that it failed.
    expect(validateAnalyzerMeta(undefined)).toMatch(/missing/);
    expect(validateAnalyzerMeta(undefined)).toMatch(/reload/i);
  });
});
