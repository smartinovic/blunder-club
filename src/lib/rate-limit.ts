import { sql } from "drizzle-orm";
import { db } from "./db";

export type RateLimitResult = { ok: boolean; retryAfter: number; remaining: number };

/**
 * Fixed-window per-user limit, applied in a single atomic statement so two
 * concurrent requests cannot both read the same count and pass.
 *
 * The routes that matter are the ones calling chess.com and lichess from the
 * server's IP: a runaway client there gets the whole app throttled by the
 * platform, not just itself.
 */
export async function rateLimit(
  userId: string,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const rows = await db.execute<{ count: number; elapsed: number }>(sql`
    insert into rate_limits (user_id, bucket, window_start, count)
    values (${userId}, ${bucket}, now(), 1)
    on conflict (user_id, bucket) do update set
      count = case
        when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds})
        then 1 else rate_limits.count + 1 end,
      window_start = case
        when rate_limits.window_start < now() - make_interval(secs => ${windowSeconds})
        then now() else rate_limits.window_start end
    returning count, extract(epoch from (now() - window_start))::int as elapsed
  `);

  const row = rows[0];
  // Never lock the user out because the limiter itself misbehaved.
  if (!row) return { ok: true, retryAfter: 0, remaining: limit };

  const count = Number(row.count);
  const elapsed = Number(row.elapsed);
  return {
    ok: count <= limit,
    retryAfter: Math.max(1, windowSeconds - elapsed),
    remaining: Math.max(0, limit - count),
  };
}

/** A 429 with the headers a well-behaved client needs. */
export function tooManyRequests(result: RateLimitResult, message: string): Response {
  return Response.json(
    { error: message, retryAfter: result.retryAfter },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } },
  );
}
