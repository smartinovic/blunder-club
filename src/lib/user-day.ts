import { eq } from "drizzle-orm";
import { db } from "./db";
import { userPrefs } from "./schema";
import { DEFAULT_TZ, daysFromTodayInTz, normalizeTimeZone, todayInTz } from "./day";

/** The player's stored timezone, or UTC until the browser has told us one. */
export async function timeZoneFor(userId: string): Promise<string> {
  const [row] = await db
    .select({ timezone: userPrefs.timezone })
    .from(userPrefs)
    .where(eq(userPrefs.userId, userId));
  return normalizeTimeZone(row?.timezone ?? DEFAULT_TZ);
}

/** Today's date in the player's own zone. */
export async function todayFor(userId: string): Promise<string> {
  return todayInTz(await timeZoneFor(userId));
}

/** A due date `days` out, in the player's own zone. */
export async function dueDateFor(userId: string, days: number): Promise<string> {
  return daysFromTodayInTz(days, await timeZoneFor(userId));
}

/** Remember the zone the browser reports, so background reads can use it. */
export async function rememberTimeZone(userId: string, tz: string | null | undefined) {
  const zone = normalizeTimeZone(tz);
  if (zone === DEFAULT_TZ) return; // never overwrite a real zone with the default
  await db
    .insert(userPrefs)
    .values({ userId, timezone: zone, updatedAt: new Date() })
    .onConflictDoUpdate({ target: userPrefs.userId, set: { timezone: zone } });
}
