// Spaced-repetition scheduling for the blunder deck. Pure so it can be unit
// tested; the API route applies the result inside a transaction.

// Days until the next review after the Nth consecutive-ish success.
// A puzzle retires only after surviving the whole ladder (~3 months).
export const SRS_INTERVALS = [1, 3, 7, 21, 60] as const;

// A lapse sets you back two steps instead of erasing the history: a puzzle
// you have known for months should not restart from scratch on one miss.
const LAPSE_SETBACK = 2;

/**
 * Fundamentals come back on longer rungs than deck puzzles: playing out an
 * endgame against the engine costs minutes, not seconds, and the claim being
 * tested ("I can still convert this") decays slowly. Clearing the ladder
 * means the technique held across ~3 months, not that it was converted once.
 */
export const FUNDAMENTAL_INTERVALS = [7, 21, 60] as const;

export type FundamentalNext = {
  reps: number;
  lapses: number;
  dueInDays: number | null; // null = secured, nothing scheduled
  secured: boolean;
};

/**
 * Schedule a fundamental after an attempt. A failure demotes one rung and
 * brings it back tomorrow rather than erasing the history — the same
 * forgiveness the deck ladder uses.
 */
export function nextFundamental(
  prev: { reps: number; lapses: number } | null,
  passed: boolean,
): FundamentalNext {
  const prevReps = prev?.reps ?? 0;
  const prevLapses = prev?.lapses ?? 0;
  if (!passed) {
    return {
      reps: Math.max(0, prevReps - 1),
      lapses: prevLapses + 1,
      dueInDays: 1,
      secured: false,
    };
  }
  const reps = prevReps + 1;
  if (reps > FUNDAMENTAL_INTERVALS.length) {
    return { reps, lapses: prevLapses, dueInDays: null, secured: true };
  }
  return {
    reps,
    lapses: prevLapses,
    dueInDays: FUNDAMENTAL_INTERVALS[reps - 1],
    secured: false,
  };
}

export type SrsSnapshot = { reps: number; lapses: number; retired: boolean };

export type SrsNext = {
  reps: number;
  lapses: number;
  retired: boolean;
  dueInDays: number | null; // null when retired
};

export function nextSrs(prev: SrsSnapshot | null, correct: boolean): SrsNext {
  // Retired puzzles stay retired — a stray result must not resurrect them.
  if (prev?.retired) {
    return { reps: prev.reps, lapses: prev.lapses, retired: true, dueInDays: null };
  }
  const prevReps = prev?.reps ?? 0;
  const prevLapses = prev?.lapses ?? 0;

  if (!correct) {
    return {
      reps: Math.max(0, prevReps - LAPSE_SETBACK),
      lapses: prevLapses + 1,
      retired: false,
      dueInDays: 1,
    };
  }

  const reps = prevReps + 1;
  if (reps > SRS_INTERVALS.length) {
    return { reps, lapses: prevLapses, retired: true, dueInDays: null };
  }
  return { reps, lapses: prevLapses, retired: false, dueInDays: SRS_INTERVALS[reps - 1] };
}
