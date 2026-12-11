import { afterEach, describe, expect, it, vi } from "vitest";
import { chesscomGames, lichessGames } from "@/lib/platforms";

afterEach(() => {
  vi.unstubAllGlobals();
});

/* ---------------- chess.com ---------------- */

function ccGame(endSec: number, n: number) {
  return {
    uuid: `g${n}`,
    url: `https://chess.com/game/${n}`,
    end_time: endSec,
    rules: "chess",
    pgn: `[ECO "B20"]\n\n1. e4 c5 *`,
    time_class: "rapid",
    time_control: "600+5",
    white: { username: "Me", rating: 1500, result: "win" },
    black: { username: "Opp", rating: 1490, result: "checkmated" },
  };
}

function stubChesscom(months: Record<string, ReturnType<typeof ccGame>[]>) {
  const base = "https://api.chess.com/pub/player/me/games";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/archives")) {
        return new Response(JSON.stringify({ archives: Object.keys(months).map((m) => `${base}/${m}`) }));
      }
      const month = url.split("/games/")[1];
      return new Response(JSON.stringify({ games: months[month] ?? [] }));
    }),
  );
}

describe("chesscomGames", () => {
  const JUL1 = Date.UTC(2026, 6, 1) / 1000;
  const AUG1 = Date.UTC(2026, 7, 1) / 1000;

  it("maps games and reports capped=false when the range is exhausted", async () => {
    stubChesscom({ "2026/08": [ccGame(AUG1 + 100, 1), ccGame(AUG1 + 200, 2)] });
    const { games, capped } = await chesscomGames("me", null, null, 50, false);
    expect(capped).toBe(false);
    expect(games).toHaveLength(2);
    expect(games[0].color).toBe("white");
    expect(games[0].result).toBe("win");
    expect(games[0].timeClass).toBe("rapid");
  });

  it("reports capped=true when maxGames truncates the range", async () => {
    stubChesscom({
      "2026/07": [ccGame(JUL1 + 100, 1), ccGame(JUL1 + 200, 2)],
      "2026/08": [ccGame(AUG1 + 100, 3), ccGame(AUG1 + 200, 4)],
    });
    const { games, capped } = await chesscomGames("me", null, null, 3, true);
    expect(capped).toBe(true);
    expect(games).toHaveLength(3);
    // Newest-first: the cap trims the far past, not recent play.
    expect(games[0].externalId).toBe("g4");
  });

  it("honors the since bound", async () => {
    stubChesscom({ "2026/08": [ccGame(AUG1 + 100, 1), ccGame(AUG1 + 5000, 2)] });
    const since = new Date((AUG1 + 100) * 1000);
    const { games } = await chesscomGames("me", since, null, 50, false);
    expect(games.map((g) => g.externalId)).toEqual(["g2"]);
  });

  it("honors the until bound (backfill fetches)", async () => {
    stubChesscom({ "2026/08": [ccGame(AUG1 + 100, 1), ccGame(AUG1 + 5000, 2)] });
    const until = new Date((AUG1 + 5000) * 1000);
    const { games } = await chesscomGames("me", null, until, 50, false);
    expect(games.map((g) => g.externalId)).toEqual(["g1"]);
  });

  it("a backfill with an old since reaches archives far beyond 6 months", async () => {
    // The last-6-months slice applies only to a true first sync (since=null);
    // a backfill always passes since, so old months must stay reachable.
    const JAN1_2025 = Date.UTC(2025, 0, 1) / 1000;
    const months: Record<string, ReturnType<typeof ccGame>[]> = {
      "2025/01": [ccGame(JAN1_2025 + 100, 1)],
    };
    // Pad 18 empty months after it so the archive list is long.
    for (let i = 1; i <= 18; i++) {
      const y = 2025 + Math.floor(i / 12);
      const m = String((i % 12) + 1).padStart(2, "0");
      months[`${y}/${m}`] ??= [];
    }
    stubChesscom(months);
    const since = new Date((JAN1_2025 - 100) * 1000);
    const until = new Date((JAN1_2025 + 5000) * 1000);
    const { games } = await chesscomGames("me", since, until, 50, false);
    expect(games.map((g) => g.externalId)).toEqual(["g1"]);
  });
});

/* ---------------- lichess ---------------- */

function liGame(createdAt: number, n: number) {
  return {
    id: `L${n}`,
    variant: "standard",
    speed: "rapid",
    createdAt,
    status: "mate",
    winner: "white",
    pgn: "1. e4 e5 *",
    clock: { initial: 600, increment: 5 },
    opening: { name: "King's Pawn", eco: "C20" },
    players: {
      white: { user: { name: "Me" }, rating: 1500 },
      black: { user: { name: "Opp" }, rating: 1480 },
    },
  };
}

describe("lichessGames", () => {
  it("pages backwards with `until` until the range is exhausted", async () => {
    const T = Date.UTC(2026, 7, 1);
    // Two "pages": the mock returns exactly as many games as requested for the
    // first call, then a short page.
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        const params = new URL(url).searchParams;
        const max = parseInt(params.get("max")!, 10);
        const until = params.get("until") ? parseInt(params.get("until")!, 10) : Infinity;
        const all = [liGame(T + 5000, 1), liGame(T + 4000, 2), liGame(T + 3000, 3), liGame(T + 2000, 4)];
        const page = all.filter((g) => g.createdAt <= until).slice(0, max);
        return new Response(page.map((g) => JSON.stringify(g)).join("\n"));
      }),
    );
    const { games, capped } = await lichessGames("me", null, null, 100, false);
    // Page size is 200, so everything fits in the first request here.
    expect(games).toHaveLength(4);
    expect(capped).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("reports capped=true at maxGames and passes until on follow-up pages", async () => {
    const T = Date.UTC(2026, 7, 1);
    const calls: URLSearchParams[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const params = new URL(url).searchParams;
        calls.push(params);
        const max = parseInt(params.get("max")!, 10);
        const until = params.get("until") ? parseInt(params.get("until")!, 10) : Infinity;
        // Endless supply of games older than `until`.
        const page = Array.from({ length: max }, (_, i) => liGame(Math.min(until, T) - i * 1000, i));
        return new Response(page.map((g) => JSON.stringify(g)).join("\n"));
      }),
    );
    const { games, capped } = await lichessGames("me", null, null, 350, false);
    expect(games).toHaveLength(350);
    expect(capped).toBe(true);
    expect(calls.length).toBe(2);
    // The second page must reach below the first page's oldest game.
    expect(calls[1].get("until")).not.toBeNull();
  });

  it("maps colors, results, and clocks", async () => {
    const T = Date.UTC(2026, 7, 1);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(liGame(T, 1)))));
    const { games } = await lichessGames("me", null, null, 10, false);
    expect(games).toHaveLength(1);
    expect(games[0].color).toBe("white");
    expect(games[0].result).toBe("win");
    expect(games[0].timeControl).toBe("600+5");
    expect(games[0].playedAt?.getTime()).toBe(T);
  });

  it("skips non-standard variants without stalling pagination", async () => {
    const T = Date.UTC(2026, 7, 1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          [JSON.stringify({ ...liGame(T, 1), variant: "atomic" }), JSON.stringify(liGame(T - 1000, 2))].join("\n"),
        ),
      ),
    );
    const { games } = await lichessGames("me", null, null, 10, false);
    expect(games.map((g) => g.externalId)).toEqual(["L2"]);
  });
});
