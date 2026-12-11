// The fundamentals curriculum: theoretical positions every improving player
// must be able to play out against resistance. Unlike the blunder deck (one
// critical move), these are played to the end vs the engine: win the won ones,
// hold the drawn ones, and stay better in the ones that are only an advantage.
//
// The endgames are recognisable from material alone, so they can be prescribed
// from the player's own blunders (see fundamentals-match). Attacking, defending
// and imbalance positions have no material signature — they are browsed by
// rating band instead, which is why the matcher never returns them.

export type FundamentalPosition = {
  id: string;
  group:
    | "Checkmates"
    | "King & pawn"
    | "Rook endgames"
    | "Pawn races"
    | "Attacking"
    | "Defending"
    | "Imbalances";
  title: string;
  fen: string;
  userColor: "white" | "black";
  // win = deliver mate; draw = survive; convert = keep the advantage alive
  // for the whole budget, which is what an imbalance actually tests.
  goal: "win" | "draw" | "convert";
  // What finishing a "win" looks like. Mate, unless the technique being taught
  // ends earlier: Lucena is over when the enemy rook falls, and the opposition
  // is over when the pawn queens. Requiring mate there fails a player who did
  // the whole exercise correctly, because the elementary mate that follows is
  // its own position in this curriculum and does not fit in the budget.
  winWhen?: "mate" | "decisive";
  idea: string;
  moveBudget: number; // user moves allowed
  minRating: number; // recommend from this rating upward (0 = everyone)
  maxRating: number; // stop recommending above this rating
};

export const FUNDAMENTALS: FundamentalPosition[] = [
  {
    id: "mate-two-rooks",
    group: "Checkmates",
    title: "Two-rook ladder mate",
    fen: "8/8/8/4k3/8/8/R7/1R2K3 w - - 0 1",
    userColor: "white",
    goal: "win",
    idea: "Alternate rook checks rank by rank, driving the king to the edge like climbing a ladder. Keep the rooks far from the enemy king so they can't be attacked.",
    moveBudget: 12,
    minRating: 0,
    maxRating: 1100,
  },
  {
    id: "mate-queen",
    group: "Checkmates",
    title: "Queen checkmate",
    fen: "8/8/8/4k3/8/8/3Q4/4K3 w - - 0 1",
    userColor: "white",
    goal: "win",
    idea: "Box the king in with the queen a knight's-move away, shrink the box, bring your king up, and mate at the edge. The one rule: never stalemate — the queen alone can't mate.",
    moveBudget: 18,
    minRating: 0,
    maxRating: 1400,
  },
  {
    id: "mate-rook",
    group: "Checkmates",
    title: "Rook checkmate",
    fen: "8/8/8/4k3/8/8/3R4/4K3 w - - 0 1",
    userColor: "white",
    goal: "win",
    idea: "The rook cuts off a rank or file; your king walks up to take opposition; when the kings face each other, check — the king is forced back. Repeat to the edge.",
    moveBudget: 25,
    minRating: 0,
    maxRating: 1700,
  },
  {
    id: "kp-opposition-win",
    group: "King & pawn",
    title: "King and pawn: win with the opposition",
    fen: "4k3/8/8/4K3/4P3/8/8/8 w - - 0 1",
    userColor: "white",
    goal: "win",
    winWhen: "decisive",
    idea: "The king leads, the pawn follows. Take the opposition (kings facing, other side to move), outflank, and only push the pawn when the king already controls the promotion path.",
    moveBudget: 25,
    minRating: 0,
    maxRating: 2000,
  },
  {
    id: "kp-opposition-draw",
    group: "King & pawn",
    title: "King and pawn: hold the draw",
    fen: "8/3k4/8/8/4K3/4P3/8/8 b - - 0 1",
    userColor: "black",
    goal: "draw",
    idea: "Step in front of the pawn and take the opposition every time the enemy king comes forward; retreat straight back on the pawn's file. If you always answer king-forward with opposition, the pawn never promotes.",
    moveBudget: 22,
    minRating: 900,
    maxRating: 2000,
  },
  {
    id: "square-rule",
    group: "Pawn races",
    title: "Catch the runner: the square rule",
    fen: "8/8/8/7p/8/5K2/8/4k3 w - - 0 1",
    userColor: "white",
    goal: "draw",
    idea: "Draw the square from the pawn to its promotion rank. If your king can step into the square, it catches the pawn — count squares, don't calculate every move.",
    moveBudget: 12,
    minRating: 0,
    maxRating: 1400,
  },
  {
    id: "lucena",
    group: "Rook endgames",
    title: "Lucena: building the bridge",
    fen: "1K6/1P1k4/8/8/8/8/r7/2R5 w - - 0 1",
    userColor: "white",
    goal: "win",
    winWhen: "decisive",
    idea: "Your king is stuck in front of its own pawn and the enemy rook checks from the side. The bridge solves it: drive the king back, rook to the fourth rank, king out toward the checks, then block the last check with the rook. The single most important winning technique in rook endgames.",
    moveBudget: 20,
    minRating: 1100,
    maxRating: 2200,
  },
  {
    id: "philidor",
    group: "Rook endgames",
    title: "Philidor: the third-rank defense",
    fen: "4k3/7R/r7/4PK2/8/8/8/8 b - - 0 1",
    userColor: "black",
    goal: "draw",
    idea: "Keep your rook on your third rank so the enemy king can't cross. The moment the pawn steps onto that rank, swing the rook behind and check from the rear forever. Passive defense loses; this doesn't.",
    moveBudget: 20,
    minRating: 1100,
    maxRating: 2200,
  },
  {
    id: "attack-rook-lift",
    group: "Attacking",
    title: "Finish it: your own rook is in the way",
    fen: "4r2k/6Rp/p3q2P/1p3pQ1/8/P7/1P2p3/K7 w - - 0 1",
    userColor: "white",
    goal: "win",
    idea: "Everything is already aimed at their king — including your rook, which is sitting on the square you want to mate on. Attacks like this are missed by looking for a good move instead of the forcing one.",
    moveBudget: 5,
    minRating: 0,
    maxRating: 1600,
  },
  {
    id: "attack-back-rank",
    group: "Attacking",
    title: "Finish it: buy off the back-rank guard",
    fen: "5rk1/5ppp/1q6/8/1p6/4RQ2/2r3PP/5R1K w - - 0 1",
    userColor: "white",
    goal: "win",
    idea: "Their king has no luft, so the back rank is the mating net and exactly one piece defends it. The whole position is the question of how to remove that piece with check.",
    moveBudget: 6,
    minRating: 0,
    maxRating: 1600,
  },
  {
    id: "attack-two-rooks",
    group: "Attacking",
    title: "Finish it: check first, count material never",
    fen: "7k/1Q4p1/p6p/8/8/5rqP/P4rP1/R5RK b - - 0 1",
    userColor: "black",
    goal: "win",
    idea: "Their queen is attacking you too, so this is decided by whoever checks first. Two heavy pieces already sit next to their king, and one pawn is all that holds the position together.",
    moveBudget: 5,
    minRating: 0,
    maxRating: 1700,
  },
  {
    id: "defend-bishop-pawn",
    group: "Defending",
    title: "Hold it: bishop pawn against a queen",
    fen: "7K/8/8/8/8/2k5/2p5/6Q1 b - - 0 1",
    userColor: "black",
    goal: "draw",
    idea: "A queen beats a lone pawn on the seventh — except a bishop pawn or a rook pawn, where stopping the promotion square is stalemate. Worth knowing before you ever resign one.",
    moveBudget: 18,
    minRating: 900,
    maxRating: 2200,
  },
  {
    id: "defend-opposite-bishops",
    group: "Defending",
    title: "Hold it: opposite-coloured bishops",
    fen: "8/8/4k3/8/2b5/1PK5/1P6/2B5 b - - 0 1",
    userColor: "black",
    goal: "draw",
    idea: "Two pawns down and completely drawn. With opposite-coloured bishops their bishop can never attack yours or the squares you hold, so one blockade holds everything.",
    moveBudget: 20,
    minRating: 1100,
    maxRating: 2200,
  },
  {
    id: "imbalance-knight-vs-rook",
    group: "Imbalances",
    title: "Convert it: the knight forks the rook",
    fen: "8/6p1/5p1p/4n3/6kP/4R1P1/2PK4/8 b - - 0 1",
    userColor: "black",
    goal: "convert",
    idea: "You are the exchange down and winning. Their king and rook stand one knight move apart, and your king is far more active. Material is a summary, not a verdict.",
    moveBudget: 16,
    minRating: 0,
    maxRating: 1800,
  },
  {
    id: "imbalance-rooks-vs-knight",
    group: "Imbalances",
    title: "Convert it: one knight, two rooks",
    fen: "4rk2/1R3p1p/R5pP/8/4n3/P7/8/K7 b - - 0 1",
    userColor: "black",
    goal: "convert",
    idea: "Two rooks against your rook and knight, and you are still much better: their rooks are tangled defending each other on the queenside, which is also where a knight can hit both.",
    moveBudget: 16,
    minRating: 1000,
    maxRating: 1900,
  },
  {
    id: "imbalance-queen-pair",
    group: "Imbalances",
    title: "Convert it: hit the queen and the loose rook",
    fen: "8/6pk/1pqr2bp/8/2P2Q2/7P/3R2PK/5R2 b - - 0 1",
    userColor: "black",
    goal: "convert",
    idea: "Queen, rook and bishop all pointing at their king, and their second rook is undefended. One move asks them to save both.",
    moveBudget: 16,
    minRating: 1300,
    maxRating: 2200,
  },
];

export const GROUP_ORDER = [
  "Checkmates",
  "King & pawn",
  "Pawn races",
  "Rook endgames",
  "Attacking",
  "Defending",
  "Imbalances",
] as const;

/** Pieces of one colour left on the board, kings excluded. */
export function pieces(fen: string, color: "white" | "black"): string[] {
  const board = fen.split(" ")[0] ?? "";
  const mine = color === "white" ? /[PNBRQ]/g : /[pnbrq]/g;
  return board.match(mine) ?? [];
}

/**
 * A `winWhen: "decisive"` technique that has done its job without mate: the
 * pawn queened, or the last defender was captured. What remains from there is
 * an elementary mate — taught by its own position in this curriculum — so
 * asking for it here fails players who executed the exercise perfectly.
 *
 * Returns the reason, or null while the work is still to do.
 */
export function decisiveWin(
  startFen: string,
  nowFen: string,
  color: "white" | "black",
): "promoted" | "defender-gone" | null {
  const had = pieces(startFen, color);
  const has = pieces(nowFen, color);
  const queen = color === "white" ? "Q" : "q";
  if (has.includes(queen) && !had.includes(queen)) return "promoted";
  const opponent = color === "white" ? "black" : "white";
  if (pieces(startFen, opponent).length > 0 && pieces(nowFen, opponent).length === 0 && has.length > 0)
    return "defender-gone";
  return null;
}

export function recommendedFor(rating: number | null): Set<string> {
  const r = rating ?? 1000;
  return new Set(
    FUNDAMENTALS.filter((p) => r >= p.minRating && r <= p.maxRating).map((p) => p.id),
  );
}


/**
 * How each position is actually won or held, plus a model line played out by
 * Stockfish against its own best defence. The curriculum used to state a
 * technique and leave you to rediscover it from failures alone.
 */
export const FUNDAMENTAL_METHOD: Record<string, { steps: string[]; line: string[] }> = {
  "mate-two-rooks": {
    steps: [
      "Put one rook on a rank the enemy king cannot cross — that is the wall.",
      "Check with the other rook on the next rank along, pushing the king back one step.",
      "If the king walks at a rook, slide that rook far away along its rank and keep going.",
      "Repeat rank by rank until the king is on the edge, then mate with the second rook.",
    ],
    line: ["Rb5+", "Kd6", "Ra6+", "Kc7", "Rh6", "Kd8", "Rb7", "Kc8", "Rhh7", "Kd8", "Rh8#"],
  },
  "mate-queen": {
    steps: [
      "Put the queen a knight's-move from the enemy king — that shrinks its box without stalemating it.",
      "Repeat: each queen move makes the box smaller. The king is herded to the edge on its own.",
      "Only now walk your king up; the queen alone cannot mate.",
      "Mate on the edge with the queen next to the king, defended by your king.",
    ],
    line: ["Qd7", "Kf6", "Ke2", "Ke5", "Kf3", "Kf6", "Kf4", "Kg6", "Qe7", "Kh6", "Kf5", "Kh5", "Qg5#"],
  },
  "mate-rook": {
    steps: [
      "Cut the king off with the rook so it has fewer ranks (or files) to live on.",
      "March your king up until it stands directly opposite the enemy king, one square between them.",
      "With the kings facing, check: the king must retreat a rank.",
      "Re-take the opposition and check again, until the king is on the edge and the check is mate.",
    ],
    line: ["Kf2", "Ke4", "Rd1", "Kf5", "Re1", "Kf4", "Kg2", "Kg5", "Kg3", "Kf5", "Re2", "Kg6", "Kg4", "Kf6", "Re1", "Kg7", "Kf5", "Kf7", "Kg5", "Kg7", "Rf1", "Kh8", "Kg6", "Kg8", "Rf7", "Kh8", "Rf8#"],
  },
  "kp-opposition-win": {
    steps: [
      "The king leads, the pawn follows. Pushing the pawn first is the usual way to throw this away.",
      "Aim to reach the square in front of your pawn with your king, with the enemy king to move.",
      "Take the opposition — kings facing with one square between, opponent to move — then outflank sideways.",
      "Push the pawn only once your king already controls the promotion square.",
    ],
    line: ["Ke6", "Kd8", "Kd6", "Ke8", "e5", "Kf8", "e6", "Kg8", "e7", "Kf7", "Kd7", "Kg6", "e8=Q+", "Kf5", "Qe2", "Kg6", "Ke6", "Kg5", "Qe4", "Kh6", "Kf6", "Kh5", "Qa4", "Kh6", "Qh4#"],
  },
  "kp-opposition-draw": {
    steps: [
      "Stand your king directly in front of the pawn — never to the side.",
      "When the enemy king steps up, take the opposition: face it with one square between.",
      "Retreat straight back down the pawn's file, never sideways.",
      "On the back rank, step onto the promotion square as the pawn arrives: it is stalemate or the pawn falls.",
    ],
    line: ["Ke6", "Kf4", "Kf6", "e4", "Ke6", "e5", "Ke7", "Kf5", "Kf7", "e6+", "Ke8", "Ke5", "Ke7", "Kf5", "Ke8", "Kf6", "Kf8", "Kf5", "Ke8"],
  },
  "square-rule": {
    steps: [
      "Draw the square whose corner is the pawn and whose side reaches the promotion rank.",
      "If your king can step inside that square on your move, the pawn is caught — no calculation needed.",
      "Move diagonally so each step both chases the pawn and stays inside the square.",
      "A pawn on its starting rank counts from the third rank: it gets its double step for free.",
    ],
    line: ["Kf4", "h4", "Kg4", "h3", "Kxh3"],
  },
  "lucena": {
    steps: [
      "Your king is stuck in front of its own pawn, so it must come out — but the enemy king guards the square it wants, and the rook will check it the whole way.",
      "Check first to push the enemy king back (Rc7+), then lift the rook to the fourth rank (Rc4) and check again to drive the king a file further (Rd4+). Now c7 is free and the rook is on the rank where it will block.",
      "Walk your king out toward the checking rook: Kc7, then after each check keep stepping toward it — b6, c6, b5.",
      "When the last check comes, put the rook in the way on the fourth rank (Rb4). That is the bridge: the check is blocked, the rook trade is forced, and the pawn queens.",
    ],
    // Hand-written and verified move by move. Left to itself the engine finds
    // faster material shortcuts that demonstrate nothing; this is the
    // technique the steps describe, in the position the books use.
    line: [
      "Rc7+", "Kd8", "Rc4", "Kd7", "Rd4+", "Ke7", "Kc7", "Rc2+", "Kb6", "Rb2+",
      "Kc6", "Rc2+", "Kb5", "Rb2+", "Rb4", "Rxb4+", "Kxb4",
    ],
  },
  "philidor": {
    steps: [
      "Keep your rook on your own third rank. The enemy king cannot cross it, so nothing is happening.",
      "Just shuffle the rook along that rank while the enemy king approaches — do nothing, on purpose.",
      "The moment the pawn advances to your third rank, it blocks its own king's shelter.",
      "Now drop the rook to the far end of the board and check from behind. The checks never run out.",
    ],
    line: ["Kf8", "e6", "Ra3", "Rf7+", "Ke8", "Kf6", "Rf3+", "Kg6", "Rxf7", "exf7+", "Kf8", "Kf6"],
  },
  "attack-rook-lift": {
    steps: [
      "Count their king's escape squares first: h8 has only h7 — and your own rook is standing on g7, the square you want to mate on.",
      "So look for one move that removes the guard and clears that square, with check.",
      "Rxh7+ does both. The king must take: g8 is covered by your queen down the open g-file.",
      "Then Qg7 is mate, held up by the h6 pawn. Calculate all the way to mate before you give up the rook.",
    ],
    line: ["Rxh7+", "Kxh7", "Qg7#"],
  },
  "attack-back-rank": {
    steps: [
      "Their king sits behind f7, g7 and h7 with no luft, so the mate is on the back rank.",
      "The rook on f8 is the only thing defending it. Ask what mate would look like if that rook were somewhere else.",
      "Qxf7+ buys it off with check — the rook has to take, and it is no longer guarding f8.",
      "Re8+ forces it back as a block, and Rfxf8 is mate. Count the whole line before you give the queen.",
    ],
    line: ["Qxf7+", "Rxf7", "Re8+", "Rf8", "Rfxf8#"],
  },
  "attack-two-rooks": {
    steps: [
      "Their king on h1 has only g1, g2 and h2 — and your rook on f2 already covers g2 and h2.",
      "Their queen is hitting you as well, so slow moves lose. Only checks count from here.",
      "The g2 pawn is the one thing keeping a rook off h3. Qxh3+ removes it with check, so they never get a move.",
      "gxh3 is forced and Rxh3 is mate. If your forcing line does not end in mate, it is the wrong line.",
    ],
    line: ["Qxh3+", "gxh3", "Rxh3#"],
  },
  "defend-bishop-pawn": {
    steps: [
      "Your pawn is one square from queening and their king is on the far side of the board. Leave the pawn where it stands — it is the whole defence.",
      "Keep your king touching it: b1, b2, c1 and d1 all defend c2. Step aside only when a check makes you.",
      "This is why it holds: with your king on a1, the queen capturing on c2 is stalemate. She can check forever and still never take the pawn.",
      "So the win needs their king, and it can never get close. A rook pawn draws the same way; a knight or centre pawn has no stalemate and loses.",
    ],
    line: ["Kb2", "Qb6+", "Ka1", "Qg1+", "Kb2", "Qd4+", "Kc1", "Qb6", "Kd1", "Qd4+", "Kc1", "Qg4"],
  },
  "defend-opposite-bishops": {
    steps: [
      "Their pawns are doubled on the b-file, so both of them have to cross b5. That single square is the entire game.",
      "Your bishop is light-squared and b5 is a light square: sit on the f1–a6 diagonal and b5 is covered forever.",
      "Bring your king across to c6 so b5 is guarded twice. Their dark-squared bishop can never attack either defender.",
      "Then hold the diagonal — e2, f3, f1 are all the same move as far as b5 is concerned. There is no way through.",
    ],
    line: ["Be2", "Kb4", "Kd5", "Bd2", "Kc6", "Bc1", "Bf3", "Ka5", "Be2", "b4", "Bf1", "Bf4"],
  },
  "imbalance-knight-vs-rook": {
    steps: [
      "Before counting material, check whether their pieces stand a knight move apart. Their king on d2 and rook on e3 do.",
      "Nc4+ hits both at once, and because it is check they get no time to save the rook.",
      "Take the rook. The material is level again, but your king on g4 is already eating their kingside pawns.",
      "Then run the f-pawn with the king escorting it. You are not asked to mate — being clearly better after sixteen moves is the conversion.",
    ],
    line: ["Nc4+", "Kd3", "Nxe3", "Kxe3", "Kxg3", "c4", "f5", "c5", "f4+", "Ke4"],
  },
  "imbalance-rooks-vs-knight": {
    steps: [
      "Two rooks defending each other look solid, but rooks side by side also stand on squares a knight can fork.",
      "Nc5 attacks a6 and b7 at the same time. They can defend one rook — they cannot rescue both.",
      "Trade the knight for a rook. Now it is rook for rook, their king is stuck in the corner and yours is free.",
      "Push the f-pawn and keep your rook active. Still clearly better after sixteen moves is the whole task.",
    ],
    line: ["Nc5", "Rbb6", "Nxa6", "Rxa6", "f5", "Kb2", "Kf7", "Ra7+", "Kf6", "Rxh7"],
  },
  "imbalance-queen-pair": {
    steps: [
      "Their rook on f1 has nothing defending it, and their queen is on the same file. That is one move, not two.",
      "Rf6 attacks the queen and lines up on f1 behind it. Whichever they save, you take the other.",
      "Take the rook, then drop the bishop back to f7 so your own king has a shield. Their checks are noise, not danger.",
      "Walk your king toward the centre where the checks run out and keep the material. Sixteen moves still clearly better is the goal, not mate.",
    ],
    line: ["Rf6", "Qb8", "Rxf1", "Rd8", "Bf7", "Rh8+", "Kg6", "Qg3+", "Kf6", "Qh4+", "Ke6", "Qg4+", "Rf5", "Qxg7"],
  },
};
