import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { clientErrors } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

const KINDS = new Set(["engine", "analysis", "save", "fetch", "unhandled"]);
const MAX_MESSAGE = 500;
const MAX_CONTEXT = 2_000;
// Keep the table small: a failing engine can report often, and none of this is
// worth unbounded storage.
const KEEP_PER_USER = 200;

/** Record one client-side failure. Best-effort: never fails the caller loudly. */
export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;

  // A tight loop reporting errors must not become its own outage.
  const limit = await rateLimit(userId, "errors", 60, 300);
  if (!limit.ok) return new Response(null, { status: 204 });

  let body: { kind?: unknown; message?: unknown; context?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const kind = typeof body.kind === "string" && KINDS.has(body.kind) ? body.kind : "unhandled";
  const message =
    typeof body.message === "string" && body.message.trim()
      ? body.message.slice(0, MAX_MESSAGE)
      : "(no message)";
  let context: Record<string, unknown> | null = null;
  if (body.context && typeof body.context === "object") {
    const serialized = JSON.stringify(body.context).slice(0, MAX_CONTEXT);
    try {
      context = JSON.parse(serialized) as Record<string, unknown>;
    } catch {
      context = { truncated: serialized };
    }
  }

  await db.insert(clientErrors).values({
    userId,
    kind,
    message,
    context,
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
  });

  // Trim anything past the retention window for this user.
  await db.execute(sql`
    delete from client_errors
    where user_id = ${userId}
      and id not in (
        select id from client_errors where user_id = ${userId}
        order by created_at desc limit ${KEEP_PER_USER}
      )
  `);

  return new Response(null, { status: 204 });
}

/** Recent failures, for the "Recent problems" panel in Settings. */
export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  const since = new Date(Date.now() - 14 * 86_400_000);

  const [rows, summary] = await Promise.all([
    db
      .select()
      .from(clientErrors)
      .where(and(eq(clientErrors.userId, userId), gte(clientErrors.createdAt, since)))
      .orderBy(desc(clientErrors.createdAt))
      .limit(25),
    db
      .select({ kind: clientErrors.kind, n: sql<number>`count(*)::int` })
      .from(clientErrors)
      .where(and(eq(clientErrors.userId, userId), gte(clientErrors.createdAt, since)))
      .groupBy(clientErrors.kind),
  ]);

  return Response.json({ errors: rows, summary });
}

/** Clear the log once the problems have been dealt with. */
export async function DELETE() {
  const { userId, error } = await requireUser();
  if (error) return error;
  await db.delete(clientErrors).where(eq(clientErrors.userId, userId));
  return Response.json({ ok: true });
}
