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

/**
 * Deletes every row of the user's data. Auth identity stays with Clerk, and
 * the rate-limit counters stay (see below).
 */
export async function DELETE() {
  const { userId, error } = await requireUser();
  if (error) return error;

  await db.transaction(async (tx) => {
    await tx.delete(trainingLog).where(eq(trainingLog.userId, userId));
    await tx.delete(srs).where(eq(srs.userId, userId));
    await tx.delete(blunders).where(eq(blunders.userId, userId));
    await tx.delete(games).where(eq(games.userId, userId));
    await tx.delete(fundamentals).where(eq(fundamentals.userId, userId));
    await tx.delete(openingLines).where(eq(openingLines.userId, userId));
    await tx.delete(drills).where(eq(drills.userId, userId));
    await tx.delete(drillAttempts).where(eq(drillAttempts.userId, userId));
    await tx.delete(plans).where(eq(plans.userId, userId));
    await tx.delete(userPrefs).where(eq(userPrefs.userId, userId));
    await tx.delete(clientErrors).where(eq(clientErrors.userId, userId));
    // rate_limits stays: one counter per action (user id, count, window start),
    // and wiping it would let delete-and-relink reset every limit.
    await tx.delete(linkedAccounts).where(eq(linkedAccounts.userId, userId));
  });

  return Response.json({ ok: true });
}
