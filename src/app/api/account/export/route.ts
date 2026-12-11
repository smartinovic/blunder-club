import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  blunders,
  clientErrors,
  drillAttempts,
  drills,
  fundamentals,
  games,
  linkedAccounts,
  openingLines,
  plans,
  srs,
  trainingLog,
  userPrefs,
} from "@/lib/schema";
import { requireUser } from "@/lib/auth";

/** Everything stored about the user, as a single JSON download. */
export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;

  const [
    accounts,
    myGames,
    myBlunders,
    srsRows,
    logRows,
    fundRows,
    openingRows,
    drillRows,
    drillAttemptRows,
    prefRows,
    planRows,
    errorRows,
  ] = await Promise.all([
      db.select().from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
      db.select().from(games).where(eq(games.userId, userId)),
      db.select().from(blunders).where(eq(blunders.userId, userId)),
      db.select().from(srs).where(eq(srs.userId, userId)),
      db.select().from(trainingLog).where(eq(trainingLog.userId, userId)),
      db.select().from(fundamentals).where(eq(fundamentals.userId, userId)),
      db.select().from(openingLines).where(eq(openingLines.userId, userId)),
      db.select().from(drills).where(eq(drills.userId, userId)),
      db.select().from(drillAttempts).where(eq(drillAttempts.userId, userId)),
      db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
      db.select().from(plans).where(eq(plans.userId, userId)),
      db.select().from(clientErrors).where(eq(clientErrors.userId, userId)),
    ]);

  const body = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      linkedAccounts: accounts,
      games: myGames,
      blunders: myBlunders,
      srs: srsRows,
      trainingLog: logRows,
      fundamentals: fundRows,
      openingLines: openingRows,
      drills: drillRows,
      drillAttempts: drillAttemptRows,
      preferences: prefRows,
      plans: planRows,
      errorReports: errorRows,
    },
    null,
    2,
  );

  return new Response(body, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": 'attachment; filename="blunder-club-export.json"',
    },
  });
}
