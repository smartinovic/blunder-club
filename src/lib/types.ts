// Shared types and labels used by both the client analyzer and the server.

export type Platform = "chesscom" | "lichess";

export type GameForAnalysis = {
  id: string;
  pgn: string;
  color: "white" | "black";
  timeControl: string | null;
  url: string | null;
};

export type BlunderPayload = {
  ply: number;
  moveNumber: number;
  fen: string;
  oppLastMove: string | null;
  oppLastUci: string | null;
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  pv: string[];
  evalBefore: number;
  evalAfter: number;
  cpLoss: number;
  mateBefore: number | null;
  mateAfter: number | null;
  clockBefore: number | null;
  clockAfter: number | null;
  timeSpent: number | null;
  phase: "opening" | "middlegame" | "endgame";
  severity: "losing" | "advantage_lost" | "still_winning";
  tags: string[];
};

export type AnalysisResult = {
  gameId: string;
  moveCount: number;
  blunders: BlunderPayload[];
};

// Bumped whenever detection semantics change so stored blunders stay
// attributable. v2: snap-move no longer double-counts the clock increment.
export const ANALYZER_VERSION = 2;
export const ENGINE_BUILD = "stockfish-18-lite-single";

export type AnalyzerMeta = {
  version: number;
  engine: string;
  nodes: number;
  blunderCp: number;
};

// What happened on one training attempt. `also_good` = not the engine's first
// choice but verified equivalent by a client-side engine check.
export type TrainVerdictKind = "correct" | "also_good" | "repeated" | "wrong" | "revealed";

export const TAG_LABELS: Record<string, string> = {
  hung_piece: "hung a piece",
  missed_opponent_threat: "missed opponent's threat",
  missed_tactic: "missed a tactic",
  missed_mate: "missed a mate",
  allowed_mate: "allowed mate",
  time_pressure: "time pressure",
  snap_move: "moved too fast",
  opening: "opening",
  unclassified: "unclassified",
};

export const SEVERITY_LABELS: Record<string, string> = {
  losing: "lost the game here",
  advantage_lost: "advantage gone",
  still_winning: "still better after",
};

// Analysis thresholds — keep in sync with the training-plan copy.
export const BLUNDER_CP = 200;
export const ALREADY_LOST_CP = -300;
export const CLAMP_CP = 1000;
export const ENGINE_NODES = 80_000;

export type TrainQueueItem = {
  id: string; // blunder id
  fen: string;
  color: "white" | "black";
  playedSan: string;
  playedUci: string;
  bestSan: string;
  bestUci: string;
  pv: string[];
  evalBefore: number;
  evalAfter: number;
  cpLoss: number;
  mateBefore: number | null;
  mateAfter: number | null;
  clockBefore: number | null;
  timeSpent: number | null;
  phase: string;
  severity: string;
  tags: string[];
  moveNumber: number;
  oppLastMove: string | null;
  oppLastUci: string | null;
  opening: string | null;
  gameUrl: string | null;
  playedAt: string | null;
  myRating: number | null;
  oppRating: number | null;
};
