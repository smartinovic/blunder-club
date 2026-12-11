import { describe, expect, it } from "vitest";
import { activeBlunders, activeGames, activeSrs } from "@/lib/games-scope";
import { eq, isNotNull } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { games, srs } from "@/lib/schema";

/**
 * The point of activeGames is that *every* profile read excludes archived
 * games. A query that forgets it silently averages two players' histories
 * together, so assert the clause is always present and composes.
 */
const dialect = new PgDialect();

/** The clause as the SQL it will actually become. */
function sqlOf(clause: ReturnType<typeof activeGames>): string {
  return dialect.sqlToQuery(clause!).sql.toLowerCase();
}

describe("activeGames", () => {
  it("always excludes archived games", () => {
    expect(sqlOf(activeGames("user_1"))).toContain("archived_at");
  });

  it("scopes to the user", () => {
    expect(sqlOf(activeGames("user_1"))).toContain("user_id");
  });

  it("keeps extra conditions alongside the archive filter", () => {
    const s = sqlOf(activeGames("user_1", isNotNull(games.analyzedAt), eq(games.platform, "lichess")));
    expect(s).toContain("archived_at");
    expect(s).toContain("analyzed_at");
    expect(s).toContain("platform");
  });

  it("ignores undefined conditions so callers can pass optional filters", () => {
    expect(() => activeGames("user_1", undefined)).not.toThrow();
    expect(sqlOf(activeGames("user_1", undefined))).toContain("archived_at");
  });
});

describe("rate limit response shape", () => {
  it("sends Retry-After so a client can back off correctly", async () => {
    const { tooManyRequests } = await import("@/lib/rate-limit");
    const res = tooManyRequests({ ok: false, retryAfter: 42, remaining: 0 }, "slow down");
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    await expect(res.json()).resolves.toMatchObject({ error: "slow down", retryAfter: 42 });
  });
});

describe("activeBlunders / activeSrs", () => {
  it("keeps a blunder only while its game is not archived", () => {
    const s = sqlOf(activeBlunders("user_1"));
    expect(s).toContain('"blunders"."user_id"');
    expect(s).toMatch(/exists \(select 1 from "games" where "games"\."id" = "blunders"\."game_id" and "games"\."archived_at" is null\)/);
  });

  it("keeps a review row only while its blunder's game is not archived", () => {
    const s = sqlOf(activeSrs("user_1"));
    expect(s).toContain('"srs"."user_id"');
    expect(s).toContain('"blunders"."id" = "srs"."blunder_id"');
    expect(s).toContain('"games"."archived_at" is null');
  });

  it("composes extra conditions", () => {
    const s = sqlOf(activeSrs("user_1", eq(srs.retired, false)));
    expect(s).toContain("archived_at");
    expect(s).toContain("retired");
  });
});
