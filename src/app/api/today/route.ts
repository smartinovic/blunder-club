import { and, eq, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { blunders, drillAttempts, fundamentals, openingLines, srs, trainingLog } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { activeBlunders, activeSrs } from "@/lib/games-scope";
import { computeStreak } from "@/lib/streak";
import { normalizeTimeZone, todayInTz } from "@/lib/day";
import { rememberTimeZone } from "@/lib/user-day";

/**
 * What is waiting for the player right now. This is the app's reason to come
 * back: without it, a returning user lands on a dashboard that only offers
 * more importing.
 */
export async function GET(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;

  // Validated against the runtime's zone table, not a regex — a syntactically
  // plausible but unreal zone would otherwise reach Postgres and 500.
  const tz = normalizeTimeZone(new URL(req.url).searchParams.get("tz"));
  const today = todayInTz(tz);
  // Stored so the deck, fundamentals and scheduling agree with this card.
  await rememberTimeZone(userId, tz);

  const day = sql<string>`to_char(${trainingLog.createdAt} at time zone ${tz}, 'YYYY-MM-DD')`;
  const drillDay = sql<string>`to_char(${drillAttempts.createdAt} at time zone ${tz}, 'YYYY-MM-DD')`;
  // Any attempt counts as training, not just a conversion.
  const fundDay = sql<string>`to_char(coalesce(${fundamentals.lastAttemptAt}, ${fundamentals.completedAt}) at time zone ${tz}, 'YYYY-MM-DD')`;

  const openDay = sql<string>`to_char(${openingLines.lastAttemptAt} at time zone ${tz}, 'YYYY-MM-DD')`;

  const [[deckDue], [deckNew], [fundDue], [openDue], deckDays, drillDays, fundDays, openDays, [lastRow]] =
    await Promise.all([
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(srs)
        .where(activeSrs(userId, eq(srs.retired, false), lte(srs.dueOn, today))),
      // Blunders never seen in training: the deck's backlog.
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(blunders)
        .leftJoin(srs, eq(srs.blunderId, blunders.id))
        .where(activeBlunders(userId, isNull(srs.blunderId))),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(fundamentals)
        .where(
          and(
            eq(fundamentals.userId, userId),
            eq(fundamentals.secured, false),
            lte(fundamentals.dueOn, today),
          ),
        ),
      db
        .select({ n: sql<number>`count(*)::int` })
        .from(openingLines)
        .where(
          and(
            eq(openingLines.userId, userId),
            eq(openingLines.retired, false),
            lte(openingLines.dueOn, today),
          ),
        ),
      // A streak means "you trained", not "you trained in the deck" — drills
      // and fundamentals count too, or the chip lies to a daily drill user.
      db
        .selectDistinct({ day })
        .from(trainingLog)
        .where(
          and(
            eq(trainingLog.userId, userId),
            or(isNull(trainingLog.kind), ne(trainingLog.kind, "revealed")),
          ),
        ),
      db.selectDistinct({ day: drillDay }).from(drillAttempts).where(eq(drillAttempts.userId, userId)),
      db
        .selectDistinct({ day: fundDay })
        .from(fundamentals)
        .where(eq(fundamentals.userId, userId)),
      db.selectDistinct({ day: openDay }).from(openingLines).where(eq(openingLines.userId, userId)),
      db
        .select({ at: sql<string | null>`max(${trainingLog.createdAt})` })
        .from(trainingLog)
        .where(eq(trainingLog.userId, userId)),
    ]);

  const trainedDays = [
    ...deckDays.map((d) => d.day),
    ...drillDays.map((d) => d.day),
    ...fundDays.map((d) => d.day),
    ...openDays.map((d) => d.day),
  ].filter((d): d is string => !!d);

  return Response.json({
    today,
    timezone: tz,
    deckDue: deckDue?.n ?? 0,
    deckNew: deckNew?.n ?? 0,
    fundamentalsDue: fundDue?.n ?? 0,
    openingsDue: openDue?.n ?? 0,
    streak: computeStreak(trainedDays, today),
    lastTrainedAt: lastRow?.at ?? null,
  });
}
