// Server-side fetchers for chess.com and lichess public APIs.

import type { Platform } from "./types";

const UA = "BlunderClub/1.0 (training tool; contact via app)";

// A hung platform response must fail fast, not stall the sync request until
// the serverless invocation is killed. Applied per request; pagination loops
// make several such requests within the route's overall budget.
const FETCH_TIMEOUT_MS = 20_000;

export type FetchedGame = {
  externalId: string;
  url: string | null;
  pgn: string;
  timeClass: string | null;
  timeControl: string | null;
  color: "white" | "black";
  myRating: number | null;
  oppRating: number | null;
  result: "win" | "loss" | "draw";
  termination: string | null;
  opening: string | null;
  eco: string | null;
  playedAt: Date | null;
};

// `capped` = the fetch stopped at maxGames while older eligible games likely
// remain. The sync route uses it to decide how far the watermark may advance.
export type FetchResult = { games: FetchedGame[]; capped: boolean };

export function pgnHeaders(pgn: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"([^"]*)"\]/gm)) out[m[1]] = m[2];
  return out;
}

function prettifyEcoUrl(url: string | undefined): string | null {
  if (!url) return null;
  return url.replace(/\/$/, "").split("/").pop()!.replace(/-/g, " ").replace(/\.\.\./g, "…");
}

/* ---------------- chess.com ---------------- */

const CHESSCOM_LOSS = new Set(["checkmated", "timeout", "resigned", "lose", "abandoned"]);

async function ccFetch(url: string): Promise<Response> {
  return fetch(url, {
    headers: { "User-Agent": UA },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
}

export async function chesscomProfile(username: string) {
  const user = encodeURIComponent(username.toLowerCase());
  const [p, s] = await Promise.all([
    ccFetch(`https://api.chess.com/pub/player/${user}`),
    ccFetch(`https://api.chess.com/pub/player/${user}/stats`),
  ]);
  if (!p.ok) return null;
  const stats = s.ok ? await s.json() : {};
  const ratings: Record<string, number> = {};
  for (const k of ["rapid", "blitz", "bullet"]) {
    const r = stats[`chess_${k}`]?.last?.rating;
    if (r) ratings[k] = r;
  }
  return { username: (await p.json()).username as string, ratings };
}

export type ChesscomRawGame = {
  uuid?: string;
  url?: string;
  end_time?: number;
  pgn: string;
  rules?: string;
  time_class?: string;
  time_control?: string;
  white: { username: string; rating?: number; result?: string };
  black: { username: string; rating?: number; result?: string };
};

export function chesscomMapGame(g: ChesscomRawGame, user: string): FetchedGame {
  const endMs = (g.end_time ?? 0) * 1000;
  const meWhite = g.white.username.toLowerCase() === user;
  const me = meWhite ? g.white : g.black;
  const opp = meWhite ? g.black : g.white;
  const h = pgnHeaders(g.pgn);
  return {
    externalId: g.uuid ?? g.url ?? String(g.end_time),
    url: g.url ?? null,
    pgn: g.pgn,
    timeClass: g.time_class ?? null,
    timeControl: g.time_control ?? null,
    color: meWhite ? "white" : "black",
    myRating: me.rating ?? null,
    oppRating: opp.rating ?? null,
    result: me.result === "win" ? "win" : CHESSCOM_LOSS.has(me.result ?? "") ? "loss" : "draw",
    termination: me.result ?? null,
    opening: prettifyEcoUrl(h.ECOUrl) ?? h.ECO ?? null,
    eco: h.ECO ?? null,
    playedAt: g.end_time ? new Date(endMs) : null,
  };
}

export async function chesscomGames(
  username: string,
  since: Date | null,
  until: Date | null,
  maxGames: number,
  full = false,
): Promise<FetchResult> {
  const user = username.toLowerCase();
  const res = await ccFetch(
    `https://api.chess.com/pub/player/${encodeURIComponent(user)}/games/archives`,
  );
  if (!res.ok) throw new Error(`chess.com archives: HTTP ${res.status}`);
  let archives: string[] = (await res.json()).archives ?? [];

  const sinceMs = full ? 0 : (since?.getTime() ?? 0);
  const untilMs = until?.getTime() ?? Infinity;
  if (full) {
    // Full-history import: every archive, oldest games still subject to maxGames
    // (taken newest-first, so the cap trims the far past, not recent play).
  } else if (since) {
    const cutoff = `${since.getUTCFullYear()}/${String(since.getUTCMonth() + 1).padStart(2, "0")}`;
    archives = archives.filter((a) => a.slice(-7) >= cutoff);
  } else {
    archives = archives.slice(-6); // first sync: last 6 months
  }
  if (until) {
    const cutoff = `${until.getUTCFullYear()}/${String(until.getUTCMonth() + 1).padStart(2, "0")}`;
    archives = archives.filter((a) => a.slice(-7) <= cutoff);
  }

  const out: FetchedGame[] = [];
  for (const monthUrl of [...archives].reverse()) {
    const month = await ccFetch(monthUrl);
    if (!month.ok) continue;
    const monthGames = (((await month.json()).games ?? []) as ChesscomRawGame[]).reverse();
    for (const g of monthGames) {
      if (g.rules !== "chess" || !g.pgn) continue;
      const endMs = (g.end_time ?? 0) * 1000;
      if (endMs <= sinceMs || endMs >= untilMs) continue;
      out.push(chesscomMapGame(g, user));
      if (out.length >= maxGames) return { games: out, capped: true };
    }
  }
  return { games: out, capped: false };
}

/* ---------------- lichess ---------------- */

export async function lichessProfile(username: string) {
  const res = await fetch(`https://lichess.org/api/user/${encodeURIComponent(username)}`, {
    headers: { "User-Agent": UA },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const u = await res.json();
  const ratings: Record<string, number> = {};
  for (const k of ["rapid", "blitz", "bullet", "classical"]) {
    const r = u.perfs?.[k]?.rating;
    if (r && !u.perfs[k].prov) ratings[k] = r;
  }
  return { username: u.username as string, ratings };
}

type LichessRawPlayer = { user?: { name?: string }; rating?: number };

export type LichessRawGame = {
  id: string;
  variant?: string;
  pgn?: string;
  speed?: string;
  winner?: string;
  createdAt?: number;
  status?: string;
  clock?: { initial: number; increment: number };
  opening?: { name?: string; eco?: string };
  players?: { white?: LichessRawPlayer; black?: LichessRawPlayer };
};

export function lichessMapGame(g: LichessRawGame, meWhite: boolean): FetchedGame {
  const my = meWhite ? g.players?.white : g.players?.black;
  const opp = meWhite ? g.players?.black : g.players?.white;
  const result: FetchedGame["result"] = !g.winner
    ? "draw"
    : (g.winner === "white") === meWhite
      ? "win"
      : "loss";
  return {
    externalId: g.id,
    url: `https://lichess.org/${g.id}`,
    pgn: g.pgn ?? "",
    timeClass: g.speed ?? null,
    timeControl: g.clock ? `${g.clock.initial}+${g.clock.increment}` : null,
    color: meWhite ? "white" : "black",
    myRating: my?.rating ?? null,
    oppRating: opp?.rating ?? null,
    result,
    termination: g.status ?? null,
    opening: g.opening?.name ?? null,
    eco: g.opening?.eco ?? null,
    playedAt: g.createdAt ? new Date(g.createdAt) : null,
  };
}

const LICHESS_PAGE = 200;

export async function lichessGames(
  username: string,
  since: Date | null,
  until: Date | null,
  maxGames: number,
  full = false,
): Promise<FetchResult> {
  const me = username.toLowerCase();
  const out: FetchedGame[] = [];
  // The export API returns newest-first with no ascending option, so page
  // backwards with `until` until the `since` bound (or the cap) is reached.
  let pageUntil = until ? until.getTime() - 1 : null;

  for (;;) {
    const want = Math.min(LICHESS_PAGE, maxGames - out.length);
    const params = new URLSearchParams({
      max: String(want),
      perfType: "bullet,blitz,rapid,classical",
      clocks: "true",
      opening: "true",
      pgnInJson: "true",
    });
    if (since && !full) params.set("since", String(since.getTime() + 1));
    if (pageUntil !== null) params.set("until", String(pageUntil));
    const res = await fetch(
      `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`,
      {
        headers: { "User-Agent": UA, Accept: "application/x-ndjson" },
        cache: "no-store",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!res.ok) throw new Error(`lichess export: HTTP ${res.status}`);
    const text = await res.text();

    let received = 0;
    let oldest: number | null = null;
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const g = JSON.parse(line) as LichessRawGame;
      received++;
      if (typeof g.createdAt === "number") {
        oldest = oldest === null ? g.createdAt : Math.min(oldest, g.createdAt);
      }
      if (g.variant !== "standard" || !g.pgn) continue;
      const whiteName = g.players?.white?.user?.name?.toLowerCase();
      const blackName = g.players?.black?.user?.name?.toLowerCase();
      if (whiteName !== me && blackName !== me) continue;
      out.push(lichessMapGame(g, whiteName === me));
    }

    if (received < want) return { games: out, capped: false }; // range exhausted
    if (out.length >= maxGames) return { games: out, capped: true };
    if (oldest === null) return { games: out, capped: false };
    pageUntil = oldest - 1;
  }
}

/* ---------------- dispatch ---------------- */

export function fetchProfile(platform: Platform, username: string) {
  return platform === "chesscom" ? chesscomProfile(username) : lichessProfile(username);
}

export function fetchGames(
  platform: Platform,
  username: string,
  since: Date | null,
  until: Date | null,
  maxGames = 500,
  full = false,
): Promise<FetchResult> {
  return platform === "chesscom"
    ? chesscomGames(username, since, until, maxGames, full)
    : lichessGames(username, since, until, maxGames, full);
}
