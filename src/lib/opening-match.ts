// Where the player's own games meet the repertoire. Pure, so it can be unit
// tested: the API route feeds it PGNs and the lines from openings.ts.
//
// The question it answers is the one a coach asks first — not "do you know
// the Italian?" but "in the games where the Italian happened, which move did
// you actually play when the line ran out of your memory?"

export type LineMoves = { id: string; side: "white" | "black"; moves: string[] };

export type GameMatch = {
  lineId: string;
  // Plies of the game that follow the line exactly.
  matched: number;
  // Where the game left the line, if it did before the line ended.
  deviation: { ply: number; played: string; expected: string; byPlayer: boolean } | null;
};

// A line only counts as "played" once the game shares its opening moves;
// 1.e4 e5 alone is every king's-pawn game, not the Italian.
export const MIN_SHARED_PLIES = 4;

/**
 * The first `maxPlies` SAN moves of a PGN, without numbers, comments,
 * variations, NAGs or the result. Check and annotation marks are dropped so
 * "Bxf7+!?" compares equal to "Bxf7+" and "Bxf7".
 */
export function pgnMoves(pgn: string, maxPlies = 24): string[] {
  const body = pgn
    .replace(/^\s*\[[^\]]*\]\s*$/gm, "") // headers
    .replace(/\{[^}]*\}/g, " ") // comments (chess.com clocks live here)
    .replace(/;[^\n]*/g, " ");
  // Variations can nest; strip innermost first until none remain.
  let flat = body;
  for (let prev = ""; prev !== flat; ) {
    prev = flat;
    flat = flat.replace(/\([^()]*\)/g, " ");
  }
  const out: string[] = [];
  for (const tok of flat.split(/\s+/)) {
    if (!tok || /^\d+\.+$/.test(tok) || /^\$\d+$/.test(tok)) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) break;
    const san = normalizeSan(tok.replace(/^\d+\.+/, ""));
    if (!san) continue;
    out.push(san);
    if (out.length >= maxPlies) break;
  }
  return out;
}

export function normalizeSan(san: string): string {
  return san.replace(/[+#!?]+$/g, "").replace(/^0-0-0$/, "O-O-O").replace(/^0-0$/, "O-O");
}

/**
 * The repertoire line this game followed furthest, for the colour the player
 * had. Ties go to the earlier line in the list, which is the main line.
 */
export function matchGame(
  gameSans: string[],
  color: "white" | "black",
  lines: LineMoves[],
): GameMatch | null {
  let best: GameMatch | null = null;
  for (const line of lines) {
    if (line.side !== color) continue;
    const moves = line.moves.map(normalizeSan);
    let n = 0;
    while (n < moves.length && n < gameSans.length && moves[n] === gameSans[n]) n++;
    if (n < MIN_SHARED_PLIES) continue;
    if (best && n <= best.matched) continue;
    const deviation =
      n < moves.length && n < gameSans.length
        ? {
            ply: n,
            played: gameSans[n],
            expected: line.moves[n],
            // Ply 0 is White's first move.
            byPlayer: (n % 2 === 0) === (color === "white"),
          }
        : null;
    best = { lineId: line.id, matched: n, deviation };
  }
  return best;
}

export type LineEvidence = {
  lineId: string;
  games: number;
  // Games that reached the end of the line with the player on book.
  completed: number;
  // The player's own departures, most frequent first.
  playerDeviations: { ply: number; played: string; expected: string; count: number }[];
  // Where opponents left first — the positions the line has to prepare for.
  opponentDeviations: { ply: number; played: string; count: number }[];
};

/** Everything the player's games say about each line, keyed by line id. */
export function lineEvidence(
  games: { sans: string[]; color: "white" | "black" }[],
  lines: LineMoves[],
): Map<string, LineEvidence> {
  const out = new Map<string, LineEvidence>();
  const tally = (m: Map<string, { ply: number; played: string; expected: string; count: number }>, k: string, v: { ply: number; played: string; expected: string }) => {
    const cur = m.get(k);
    if (cur) cur.count++;
    else m.set(k, { ...v, count: 1 });
  };
  const own = new Map<string, Map<string, { ply: number; played: string; expected: string; count: number }>>();
  const opp = new Map<string, Map<string, { ply: number; played: string; expected: string; count: number }>>();

  for (const g of games) {
    const m = matchGame(g.sans, g.color, lines);
    if (!m) continue;
    const ev =
      out.get(m.lineId) ??
      { lineId: m.lineId, games: 0, completed: 0, playerDeviations: [], opponentDeviations: [] };
    ev.games++;
    const line = lines.find((l) => l.id === m.lineId)!;
    if (m.matched >= line.moves.length) ev.completed++;
    if (m.deviation) {
      const key = `${m.deviation.ply}:${m.deviation.played}`;
      const bucket = m.deviation.byPlayer ? own : opp;
      if (!bucket.has(m.lineId)) bucket.set(m.lineId, new Map());
      tally(bucket.get(m.lineId)!, key, m.deviation);
    }
    out.set(m.lineId, ev);
  }

  const byCount = <T extends { count: number; ply: number }>(a: T, b: T) =>
    b.count - a.count || a.ply - b.ply;
  for (const [id, ev] of out) {
    ev.playerDeviations = [...(own.get(id)?.values() ?? [])].sort(byCount);
    ev.opponentDeviations = [...(opp.get(id)?.values() ?? [])]
      .sort(byCount)
      .map(({ ply, played, count }) => ({ ply, played, count }));
  }
  return out;
}

/** "4." for White's 4th move, "4..." for Black's. */
export function moveLabel(ply: number): string {
  const num = Math.floor(ply / 2) + 1;
  return ply % 2 === 0 ? `${num}.` : `${num}...`;
}
