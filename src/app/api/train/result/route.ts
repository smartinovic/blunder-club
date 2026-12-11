import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { blunders, srs, trainingLog } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { nextSrs } from "@/lib/srs";
import { timeZoneFor } from "@/lib/user-day";
import { daysFromTodayInTz } from "@/lib/day";
import type { TrainVerdictKind } from "@/lib/types";

const KINDS = new Set<TrainVerdictKind>(["correct", "also_good", "repeated", "wrong", "revealed"]);


export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const body = (await req.json()) as {
    blunderId?: unknown;
    correct?: unknown;
    kind?: unknown;
    attemptId?: unknown;
  };
  const blunderId = body.blunderId;
  if (typeof blunderId !== "string" || typeof body.correct !== "boolean") {
    return Response.json({ error: "blunderId and correct are required" }, { status: 400 });
  }
  const correct = body.correct;
  const kind: TrainVerdictKind = KINDS.has(body.kind as TrainVerdictKind)
    ? (body.kind as TrainVerdictKind)
    : correct
      ? "correct"
      : "wrong";
  // Idempotency key from the client; retries reuse it. Older clients get a
  // fresh one (no dedupe, same as before).
  const attemptId =
    typeof body.attemptId === "string" && /^[\w-]{8,64}$/.test(body.attemptId)
      ? body.attemptId
      : crypto.randomUUID();

  const [owned] = await db
    .select({ id: blunders.id })
    .from(blunders)
    .where(and(eq(blunders.id, blunderId), eq(blunders.userId, userId)));
  if (!owned) return Response.json({ error: "Not found" }, { status: 404 });

  // Resolved before the transaction on purpose: the pool holds a single
  // connection, so any query issued *inside* a transaction would wait for a
  // connection the transaction itself is holding — a guaranteed deadlock.
  const tz = await timeZoneFor(userId);

  // The immutable attempt lands first; the schedule is derived from the locked
  // current row so concurrent submissions can't overwrite each other.
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(srs)
      .where(eq(srs.blunderId, blunderId))
      .for("update");

    // A replayed attempt (retry after a lost response) must not advance the
    // schedule twice: the unique attemptId makes the log insert a no-op, and
    // we return the already-committed state.
    const logged = await tx
      .insert(trainingLog)
      .values({ userId, blunderId, correct, kind, isReview: !!existing, attemptId })
      .onConflictDoNothing({ target: trainingLog.attemptId })
      .returning({ id: trainingLog.id });
    if (logged.length === 0) {
      return {
        reps: existing?.reps ?? 0,
        lapses: existing?.lapses ?? 0,
        retired: existing?.retired ?? false,
        dueInDays: null,
      };
    }

    const next = nextSrs(existing ?? null, correct);
    const dueOn = next.dueInDays === null ? null : daysFromTodayInTz(next.dueInDays, tz);
    await tx
      .insert(srs)
      .values({
        blunderId,
        userId,
        reps: next.reps,
        lapses: next.lapses,
        dueOn,
        retired: next.retired,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: srs.blunderId,
        set: {
          reps: next.reps,
          lapses: next.lapses,
          dueOn,
          retired: next.retired,
          updatedAt: sql`now()`,
        },
      });
    return next;
  });

  return Response.json({ reps: result.reps, retired: result.retired, dueInDays: result.dueInDays });
}
