// Consecutive-day training streak. Pure so the boundary behaviour is testable
// — the whole point of a streak is that it must never be wrong.

/**
 * Days (YYYY-MM-DD, in the player's own timezone) on which they trained,
 * counted back from today. Training today or yesterday keeps a streak alive:
 * the day is not over yet, so "you haven't trained today" must not read as a
 * broken streak until tomorrow.
 */
export function computeStreak(trainedDays: string[], today: string): number {
  const days = new Set(trainedDays);
  const cursor = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime())) return 0;

  const key = (d: Date) => d.toISOString().slice(0, 10);
  // Start from today if trained, otherwise yesterday (today is still open).
  if (!days.has(key(cursor))) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    if (!days.has(key(cursor))) return 0;
  }

  let streak = 0;
  while (days.has(key(cursor))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}
