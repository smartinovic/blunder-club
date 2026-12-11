import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { blunders, fundamentals, games, linkedAccounts, userPrefs } from "@/lib/schema";
import { activeGames } from "@/lib/games-scope";
import { requireUser } from "@/lib/auth";
import { FUNDAMENTALS, recommendedFor } from "@/lib/fundamentals";
import { matchFundamentals, type MatchKind } from "@/lib/fundamentals-match";
import { pickPrimaryTimeClass, ratingFor } from "@/lib/aggregates";
import { nextFundamental } from "@/lib/srs";
import { timeZoneFor, todayFor } from "@/lib/user-day";
import { daysFromTodayInTz } from "@/lib/day";

export type Prescription = {
  positionId: string;
  kind: MatchKind;
  blunders: number;
  lastPlayedAt: string | null;
  gameUrl: string | null;
};

/** Where a rating has to reach for more of the curriculum to be recommended. */
function nextUnlock(rating: number | null) {
  const r = rating ?? 1000;
  const upcoming = FUNDAMENTALS.filter((p) => p.minRating > r).sort(
    (a, b) => a.minRating - b.minRating,
  );
  if (upcoming.length === 0) return null;
  const at = upcoming[0].minRating;
  return { rating: at, positions: upcoming.filter((p) => p.minRating === at).map((p) => p.title) };
}

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  const today = await todayFor(userId);

  const [rows, accounts, endgameBlunders] = await Promise.all([
    db.select().from(fundamentals).where(eq(fundamentals.userId, userId)),
    db.select().from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
    // Only positions simplified enough to be a theoretical structure can
    // match, so the scan is bounded by the user's endgame blunders.
    db
      .select({
        fen: blunders.fen,
        color: games.color,
        playedAt: games.playedAt,
        url: games.url,
      })
      .from(blunders)
      .innerJoin(games, eq(blunders.gameId, games.id))
      .where(and(eq(blunders.userId, userId), activeGames(userId, isNotNull(games.playedAt))))
      .orderBy(desc(games.playedAt))
      .limit(2000),
  ]);

  // Same rating rule as the plan: follow the time control being trained for.
  const [prefs] = await db.select().from(userPrefs).where(eq(userPrefs.userId, userId));
  const analyzedClasses = await db
    .select({ timeClass: games.timeClass })
    .from(games)
    .where(activeGames(userId, isNotNull(games.analyzedAt)))
    .orderBy(desc(games.playedAt));
  const primaryTimeClass = pickPrimaryTimeClass(analyzedClasses, prefs?.primaryTimeClass ?? null);
  const { rating } = ratingFor(accounts, primaryTimeClass);

  /* ---- prescriptions: which fundamentals the player's own games call for ---- */
  const byPosition = new Map<string, Prescription>();
  for (const b of endgameBlunders) {
    for (const m of matchFundamentals(b.fen, b.color as "white" | "black")) {
      const cur = byPosition.get(m.positionId);
      if (!cur) {
        byPosition.set(m.positionId, {
          positionId: m.positionId,
          kind: m.kind,
          blunders: 1,
          lastPlayedAt: b.playedAt?.toISOString() ?? null,
          gameUrl: b.url,
        });
        continue;
      }
      cur.blunders++;
      // An exact structure outranks a family hint for the headline claim.
      if (m.kind === "exact" && cur.kind === "family") {
        cur.kind = "exact";
        cur.lastPlayedAt = b.playedAt?.toISOString() ?? cur.lastPlayedAt;
        cur.gameUrl = b.url;
      }
    }
  }

  const progress = Object.fromEntries(
    rows.map((r) => [
      r.positionId,
      {
        attempts: r.attempts,
        completedAt: r.completedAt,
        dueOn: r.dueOn,
        reps: r.reps,
        secured: r.secured,
        due: !r.secured && r.dueOn !== null && r.dueOn <= today,
      },
    ]),
  );

  const recommended = [...recommendedFor(rating)];
  const masteredRecommended = recommended.filter((id) => progress[id]?.completedAt).length;

  return Response.json({
    rating,
    progress,
    prescriptions: [...byPosition.values()].sort((a, b) => b.blunders - a.blunders),
    recommended,
    masteredRecommended,
    allRecommendedMastered: recommended.length > 0 && masteredRecommended === recommended.length,
    nextUnlock: nextUnlock(rating),
  });
}

export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const { positionId, completed, attemptId } = (await req.json()) as {
    positionId: string;
    completed: boolean;
    attemptId?: string;
  };
  const attempt =
    typeof attemptId === "string" && /^[\w-]{8,64}$/.test(attemptId) ? attemptId : null;
  if (!FUNDAMENTALS.some((p) => p.id === positionId) || typeof completed !== "boolean") {
    return Response.json({ error: "Unknown position" }, { status: 400 });
  }

  // Resolved before the transaction: with a single-connection pool, querying
  // inside the transaction would deadlock against itself.
  const tz = await timeZoneFor(userId);

  // Read-modify-write under a row lock: the schedule depends on the current
  // rung, so two quick submissions must not both advance it.
  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(fundamentals)
      .where(and(eq(fundamentals.userId, userId), eq(fundamentals.positionId, positionId)))
      .for("update");

    // A retried submission must not advance the ladder a second time: the row
    // lock serializes the writes but does not dedupe them.
    if (attempt && existing?.lastAttemptId === attempt) {
      return {
        dueOn: existing.dueOn,
        secured: existing.secured,
        reps: existing.reps,
        replayed: true,
      };
    }

    // Scheduling only applies once a position has been mastered — an attempt
    // at something never mastered is just practice.
    const wasMastered = !!existing?.completedAt;
    const schedule =
      wasMastered || completed
        ? nextFundamental({ reps: existing?.reps ?? 0, lapses: existing?.lapses ?? 0 }, completed)
        : null;
    const dueOn =
      schedule === null
        ? (existing?.dueOn ?? null)
        : schedule.dueInDays === null
          ? null
          : daysFromTodayInTz(schedule.dueInDays, tz);

    await tx
      .insert(fundamentals)
      .values({
        userId,
        positionId,
        attempts: 1,
        completedAt: completed ? new Date() : null,
        reps: schedule?.reps ?? 0,
        lapses: schedule?.lapses ?? 0,
        dueOn,
        secured: schedule?.secured ?? false,
        lastAttemptId: attempt,
        lastAttemptAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [fundamentals.userId, fundamentals.positionId],
        set: {
          attempts: sql`${fundamentals.attempts} + 1`,
          lastAttemptId: attempt,
          lastAttemptAt: new Date(),
          ...(completed ? { completedAt: new Date() } : {}),
          ...(schedule
            ? {
                reps: schedule.reps,
                lapses: schedule.lapses,
                dueOn,
                secured: schedule.secured,
              }
            : {}),
        },
      });

    return { dueOn, secured: schedule?.secured ?? false, reps: schedule?.reps ?? 0, replayed: false };
  });

  return Response.json({ ok: true, ...result });
}
