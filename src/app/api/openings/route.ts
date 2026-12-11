import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { games, linkedAccounts, openingLines, userPrefs } from "@/lib/schema";
import { activeGames } from "@/lib/games-scope";
import { requireUser } from "@/lib/auth";
import { OPENING_LINES } from "@/lib/openings";
import { lineEvidence, pgnMoves } from "@/lib/opening-match";
import { pickPrimaryTimeClass, ratingFor } from "@/lib/aggregates";
import { nextSrs } from "@/lib/srs";
import { timeZoneFor, todayFor } from "@/lib/user-day";
import { daysFromTodayInTz } from "@/lib/day";

// Enough recent games to see habits, few enough to parse on every visit.
const EVIDENCE_GAMES = 400;

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  const today = await todayFor(userId);

  const [rows, accounts, recent, [prefs]] = await Promise.all([
    db.select().from(openingLines).where(eq(openingLines.userId, userId)),
    db.select().from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
    db
      .select({ pgn: games.pgn, color: games.color, timeClass: games.timeClass })
      .from(games)
      .where(activeGames(userId, isNotNull(games.playedAt)))
      .orderBy(desc(games.playedAt))
      .limit(EVIDENCE_GAMES),
    db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
  ]);

  // Same rating rule as the plan: follow the time control being trained for.
  const primaryTimeClass = pickPrimaryTimeClass(recent, prefs?.primaryTimeClass ?? null);
  const { rating } = ratingFor(accounts, primaryTimeClass);

  const evidence = lineEvidence(
    recent.map((g) => ({ sans: pgnMoves(g.pgn), color: g.color as "white" | "black" })),
    OPENING_LINES,
  );

  const progress = Object.fromEntries(
    rows.map((r) => [
      r.lineId,
      {
        attempts: r.attempts,
        learnedAt: r.learnedAt,
        dueOn: r.dueOn,
        reps: r.reps,
        retired: r.retired,
        due: !r.retired && r.dueOn !== null && r.dueOn <= today,
      },
    ]),
  );

  // How the player opens, in their own games — so the page can say which
  // repertoire they already half-play before recommending anything.
  const firstMoves = { white: new Map<string, number>(), black: new Map<string, number>() };
  for (const g of recent) {
    const sans = pgnMoves(g.pgn, 2);
    const color = g.color as "white" | "black";
    const key = color === "white" ? sans[0] : sans.length === 2 ? `${sans[0]} ${sans[1]}` : null;
    if (key) firstMoves[color].set(key, (firstMoves[color].get(key) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([moves, games]) => ({ moves, games }));

  return Response.json({
    rating,
    gamesScanned: recent.length,
    progress,
    evidence: Object.fromEntries(evidence),
    firstMoves: { white: top(firstMoves.white), black: top(firstMoves.black) },
  });
}

export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const { lineId, clean, attemptId } = (await req.json()) as {
    lineId: string;
    clean: boolean;
    attemptId?: string;
  };
  const attempt =
    typeof attemptId === "string" && /^[\w-]{8,64}$/.test(attemptId) ? attemptId : null;
  if (!OPENING_LINES.some((l) => l.id === lineId) || typeof clean !== "boolean") {
    return Response.json({ error: "Unknown line" }, { status: 400 });
  }

  // Resolved before the transaction: with a single-connection pool, querying
  // inside the transaction would deadlock against itself.
  const tz = await timeZoneFor(userId);

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(openingLines)
      .where(and(eq(openingLines.userId, userId), eq(openingLines.lineId, lineId)))
      .for("update");

    if (attempt && existing?.lastAttemptId === attempt) {
      return { dueOn: existing.dueOn, retired: existing.retired, reps: existing.reps, replayed: true };
    }

    // Until the line has been played once from memory, misses are learning,
    // not lapses — there is nothing yet to forget.
    const learned = !!existing?.learnedAt;
    const schedule =
      learned || clean
        ? nextSrs(
            existing
              ? { reps: existing.reps, lapses: existing.lapses, retired: existing.retired }
              : null,
            clean,
          )
        : null;
    const dueOn =
      schedule === null
        ? (existing?.dueOn ?? null)
        : schedule.dueInDays === null
          ? null
          : daysFromTodayInTz(schedule.dueInDays, tz);

    await tx
      .insert(openingLines)
      .values({
        userId,
        lineId,
        attempts: 1,
        learnedAt: clean ? new Date() : null,
        reps: schedule?.reps ?? 0,
        lapses: schedule?.lapses ?? 0,
        dueOn,
        retired: schedule?.retired ?? false,
        lastAttemptId: attempt,
        lastAttemptAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [openingLines.userId, openingLines.lineId],
        set: {
          attempts: sql`${openingLines.attempts} + 1`,
          lastAttemptId: attempt,
          lastAttemptAt: new Date(),
          ...(clean && !learned ? { learnedAt: new Date() } : {}),
          ...(schedule
            ? { reps: schedule.reps, lapses: schedule.lapses, dueOn, retired: schedule.retired }
            : {}),
        },
      });

    return {
      dueOn,
      retired: schedule?.retired ?? false,
      reps: schedule?.reps ?? 0,
      replayed: false,
    };
  });

  return Response.json({ ok: true, ...result });
}
