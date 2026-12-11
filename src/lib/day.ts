// One definition of "today" for the whole app.
//
// The deck, fundamentals and the Today card all schedule by calendar day. If
// some of them use UTC and others the player's zone, then for the hours
// around local midnight they disagree about what is due — the card promises
// reviews the queue won't serve. Everything routes through here instead.

export const DEFAULT_TZ = "UTC";

/** True when `tz` is a zone this runtime actually knows. */
export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** A syntactically *and* semantically valid zone, or UTC. */
export function normalizeTimeZone(tz: string | null | undefined): string {
  if (!tz || tz.length > 64) return DEFAULT_TZ;
  return isValidTimeZone(tz) ? tz : DEFAULT_TZ;
}

/** Today's calendar date (YYYY-MM-DD) in the given zone. */
export function todayInTz(tz: string | null | undefined, now: Date = new Date()): string {
  const zone = normalizeTimeZone(tz);
  // en-CA formats as YYYY-MM-DD, which is the shape every date column uses.
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(now);
}

/**
 * A calendar date `days` after today in the given zone.
 *
 * Counted on the calendar rather than by adding milliseconds: across a DST
 * switch a "day" is 23 or 25 hours, so clock arithmetic lands a review a day
 * early or late twice a year.
 */
export function daysFromTodayInTz(
  days: number,
  tz: string | null | undefined,
  now: Date = new Date(),
): string {
  const [y, m, d] = todayInTz(tz, now).split("-").map(Number);
  // UTC arithmetic on a bare calendar date has no DST to trip over.
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  return shifted.toISOString().slice(0, 10);
}
