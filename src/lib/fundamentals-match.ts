// Links the player's own blunders to the fundamentals curriculum.
//
// The product bet is "your games are the syllabus", but fundamentals were the
// one feature you browsed rather than were prescribed. Every blunder already
// stores the FEN it happened in, so these theoretical structures can be
// recognised from material alone — no new analysis pass, no engine, just
// piece counting.
//
// Two tiers, because exact matching alone is too rare to be useful (5 hits in
// a sample of about 1,150 blunders) while a loose one would over-claim:
//   exact  — the position *is* the textbook structure
//   family — the technique is what decides positions of this shape
// The UI states which, so a prescription is never dressed up as more than it is.

export type Material = { p: number; n: number; b: number; r: number; q: number };
export type MatchKind = "exact" | "family";
export type FundamentalMatch = { positionId: string; kind: MatchKind };

const EMPTY: Material = { p: 0, n: 0, b: 0, r: 0, q: 0 };

/**
 * The curriculum positions this matcher can ever name. Only endgames have a
 * material signature; the attacking, defending and imbalance positions are
 * defined by where the pieces stand, not by what is left on the board, so they
 * are browsed by rating band rather than prescribed from a blunder.
 */
export const MATCHABLE_POSITION_IDS = new Set([
  "mate-two-rooks",
  "mate-queen",
  "mate-rook",
  "kp-opposition-win",
  "kp-opposition-draw",
  "square-rule",
  "lucena",
  "philidor",
]);

// Beyond this many pawns a rook or king-and-pawn ending is a middlegame-ish
// position where the textbook technique is not yet the deciding factor.
const FAMILY_MAX_PAWNS = 4;

/** Piece counts per side, kings excluded (both sides always have one). */
export function countMaterial(fen: string): { white: Material; black: Material } {
  const white: Material = { ...EMPTY };
  const black: Material = { ...EMPTY };
  const board = fen.split(" ")[0] ?? "";
  for (const ch of board) {
    const lower = ch.toLowerCase();
    if (lower === "p" || lower === "n" || lower === "b" || lower === "r" || lower === "q") {
      const side = ch === lower ? black : white;
      side[lower as keyof Material]++;
    }
  }
  return { white, black };
}

const total = (m: Material) => m.p + m.n + m.b + m.r + m.q;
const minors = (m: Material) => m.n + m.b;
const onlyPieces = (m: Material, kind: keyof Material, count: number) =>
  m[kind] === count && total(m) === count;

/**
 * Fundamentals this position relates to, from the given player's side.
 * Exact matches are returned alone; otherwise the family techniques.
 */
export function matchFundamentals(fen: string, userColor: "white" | "black"): FundamentalMatch[] {
  const counts = countMaterial(fen);
  const me = userColor === "white" ? counts.white : counts.black;
  const opp = userColor === "white" ? counts.black : counts.white;
  const exact = (positionId: string): FundamentalMatch[] => [{ positionId, kind: "exact" }];

  /* ---- exact textbook structures ---- */
  if (total(opp) === 0) {
    if (onlyPieces(me, "r", 2)) return exact("mate-two-rooks");
    if (onlyPieces(me, "q", 1)) return exact("mate-queen");
    if (onlyPieces(me, "r", 1)) return exact("mate-rook");
    if (onlyPieces(me, "p", 1)) return exact("kp-opposition-win");
  }
  if (total(me) === 0 && onlyPieces(opp, "p", 1)) {
    // A lone passed pawn to stop: hold the opposition, or count the square
    // when the king is racing it.
    return [
      { positionId: "kp-opposition-draw", kind: "exact" },
      { positionId: "square-rule", kind: "exact" },
    ];
  }
  if (me.r === 1 && opp.r === 1) {
    if (me.p === 1 && total(me) === 2 && total(opp) === 1) return exact("lucena");
    if (opp.p === 1 && total(opp) === 2 && total(me) === 1) return exact("philidor");
  }

  /* ---- families: the technique that decides this shape ---- */
  const quiet = me.q === 0 && opp.q === 0 && minors(me) === 0 && minors(opp) === 0;
  if (!quiet || me.p > FAMILY_MAX_PAWNS || opp.p > FAMILY_MAX_PAWNS) return [];

  if (me.r === 1 && opp.r === 1) {
    // Single rooks each with a handful of pawns: Lucena converts, Philidor holds.
    const out: FundamentalMatch[] = [];
    if (me.p > 0) out.push({ positionId: "lucena", kind: "family" });
    if (opp.p > 0) out.push({ positionId: "philidor", kind: "family" });
    return out;
  }
  if (me.r === 0 && opp.r === 0 && me.p + opp.p > 0) {
    // Pure king and pawn: opposition decides it, the square rule catches runners.
    const out: FundamentalMatch[] = [];
    if (me.p > 0) out.push({ positionId: "kp-opposition-win", kind: "family" });
    if (opp.p > 0) {
      out.push({ positionId: "kp-opposition-draw", kind: "family" });
      out.push({ positionId: "square-rule", kind: "family" });
    }
    return out;
  }
  return [];
}
