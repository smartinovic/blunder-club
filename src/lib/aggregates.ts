import { desc, eq, isNotNull } from "drizzle-orm";
import { db } from "./db";
import { blunders, games, linkedAccounts, userPrefs } from "./schema";
import { activeBlunders, activeGames } from "./games-scope";
import type { OpeningCluster, ProfileAggregates, WindowAggregates } from "./plan";

// The plan is built from a recent window, not all history — last year's
// mistakes shouldn't outvote last week's.
export const PLAN_WINDOW_GAMES = 40;
// Below these the profile is a guess, not a diagnosis.
export const MIN_GAMES_FOR_PLAN = 5;
export const MIN_BLUNDERS_FOR_PLAN = 8;
// Opening clusters need a real sample before they may be called a weakness.
const MIN_GAMES_PER_OPENING = 3;
const OPENING_SMOOTHING = 4; // pseudo-games of prior pulled toward the mean
// How many of the most recent analyzed games decide which time control the
// player is currently training in.
export const RECENT_SAMPLE = 50;

export const timeClassKey = (t: string | null | undefined) => t ?? "other";

export type RatedAccount = { platform: string; ratings: Record<string, number> | null };

/**
 * The rating to band the player by. It has to follow the time control they
 * are training for: a 1400-rapid / 1100-blitz player pinned to blitz was
 * getting rapid's band and rapid's coaching copy.
 */
export function ratingFor(
  accounts: RatedAccount[],
  timeClass: string | null,
): { rating: number | null; source: string | null } {
  const platformName = (p: string) => (p === "chesscom" ? "chess.com" : "lichess");
  // The chosen format first, then the usual seriousness order.
  const order = [timeClass, "rapid", "blitz", "classical", "bullet"].filter(
    (k): k is string => !!k,
  );
  for (const key of order) {
    for (const a of accounts) {
      const r = (a.ratings ?? {})[key];
      if (r) return { rating: r, source: `${platformName(a.platform)} ${key}` };
    }
  }
  return { rating: null, source: null };
}

/**
 * The time control the plan, its targets, and the progress trend are measured
 * in. An explicit user preference always wins. Otherwise infer from *recent*
 * play, not all-time volume: a large archive of a format the player has since
 * abandoned should not decide what they train for today.
 */
export function pickPrimaryTimeClass(
  analyzedNewestFirst: { timeClass: string | null }[],
  preference: string | null,
): string | null {
  const allTime = new Map<string, number>();
  for (const g of analyzedNewestFirst) {
    const k = timeClassKey(g.timeClass);
    allTime.set(k, (allTime.get(k) ?? 0) + 1);
  }
  // Honor the preference only if there is data in it; the selector only
  // offers classes the player has actually analyzed.
  if (preference && allTime.has(preference)) return preference;

  const recent = new Map<string, number>();
  for (const g of analyzedNewestFirst.slice(0, RECENT_SAMPLE)) {
    const k = timeClassKey(g.timeClass);
    recent.set(k, (recent.get(k) ?? 0) + 1);
  }
  const ranked = [...recent.entries()].sort(
    (a, b) => b[1] - a[1] || (allTime.get(b[0]) ?? 0) - (allTime.get(a[0]) ?? 0),
  );
  return ranked[0]?.[0] ?? null;
}

type BlunderRow = {
  gameId: string;
  tags: string[] | null;
  phase: string;
  severity: string;
  timeSpent: number | null;
};

function countTags(rows: BlunderRow[]) {
  const tagCounts: Record<string, number> = {};
  const phaseCounts: Record<string, number> = {};
  for (const b of rows) {
    for (const t of b.tags ?? []) tagCounts[t] = (tagCounts[t] ?? 0) + 1;
    phaseCounts[b.phase] = (phaseCounts[b.phase] ?? 0) + 1;
  }
  return { tagCounts, phaseCounts };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/**
 * Opening weaknesses ranked by blunder RATE per game, not raw count — a raw
 * count merely crowns the opening the player uses most. Rates are smoothed
 * toward the player's own average so tiny samples can't dominate, and
 * openings below the minimum sample are excluded entirely.
 */
export function computeOpeningClusters(
  gamesWithCounts: { opening: string | null; blunders: number }[],
): OpeningCluster[] {
  const perOpening = new Map<string, { games: number; blunders: number }>();
  let totalGames = 0;
  let totalBlunders = 0;
  for (const g of gamesWithCounts) {
    totalGames++;
    totalBlunders += g.blunders;
    if (!g.opening) continue;
    const e = perOpening.get(g.opening) ?? { games: 0, blunders: 0 };
    e.games++;
    e.blunders += g.blunders;
    perOpening.set(g.opening, e);
  }
  const prior = totalGames ? totalBlunders / totalGames : 0;
  return [...perOpening.entries()]
    .filter(([, v]) => v.games >= MIN_GAMES_PER_OPENING && v.blunders > 0)
    .map(([opening, v]) => ({
      opening,
      count: v.blunders,
      games: v.games,
      perGame: Math.round((10 * v.blunders) / v.games) / 10,
      score: (v.blunders + OPENING_SMOOTHING * prior) / (v.games + OPENING_SMOOTHING),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
    .map(({ opening, count, games, perGame }) => ({ opening, count, games, perGame }));
}

/**
 * Just the rating and the time control it should follow. computeAggregates
 * loads every blunder and game; call this when only the rating band matters
 * (a drill submission does, on every single answer).
 */
export async function lightRating(
  userId: string,
): Promise<{ rating: number | null; timeClass: string | null }> {
  const [accounts, prefsRows, recentClasses] = await Promise.all([
    db.select().from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
    db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
    db
      .select({ timeClass: games.timeClass })
      .from(games)
      .where(activeGames(userId, isNotNull(games.analyzedAt)))
      .orderBy(desc(games.playedAt))
      .limit(RECENT_SAMPLE),
  ]);
  const timeClass = pickPrimaryTimeClass(recentClasses, prefsRows[0]?.primaryTimeClass ?? null);
  return { rating: ratingFor(accounts, timeClass).rating, timeClass };
}

export async function computeAggregates(userId: string): Promise<ProfileAggregates> {
  const [accounts, myBlunders, analyzed, recentRatings, [prefs]] = await Promise.all([
    db.select().from(linkedAccounts).where(eq(linkedAccounts.userId, userId)),
    db
      .select({
        gameId: blunders.gameId,
        tags: blunders.tags,
        phase: blunders.phase,
        severity: blunders.severity,
        timeSpent: blunders.timeSpent,
      })
      .from(blunders)
      .where(activeBlunders(userId)),
    db
      .select({
        id: games.id,
        timeClass: games.timeClass,
        playedAt: games.playedAt,
        opening: games.opening,
      })
      .from(games)
      .where(activeGames(userId, isNotNull(games.analyzedAt)))
      .orderBy(desc(games.playedAt)),
    db
      .select({ myRating: games.myRating, timeClass: games.timeClass })
      .from(games)
      .where(activeGames(userId))
      .orderBy(desc(games.playedAt))
      .limit(20),
    db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
  ]);

  /* ---- all-time, all-class aggregates (the report's raw material) ---- */
  const blundersByGame = new Map<string, BlunderRow[]>();
  for (const b of myBlunders) {
    const list = blundersByGame.get(b.gameId);
    if (list) list.push(b);
    else blundersByGame.set(b.gameId, [b]);
  }

  const { tagCounts, phaseCounts } = countTags(myBlunders);
  const severityCounts: Record<string, number> = {};
  const times: number[] = [];
  for (const b of myBlunders) {
    severityCounts[b.severity] = (severityCounts[b.severity] ?? 0) + 1;
    if (b.timeSpent !== null) times.push(b.timeSpent);
  }

  /* ---- time-class segmentation ---- */
  const byTimeClass: Record<string, { games: number; blunders: number }> = {};
  for (const g of analyzed) {
    const k = timeClassKey(g.timeClass);
    const e = (byTimeClass[k] ??= { games: 0, blunders: 0 });
    e.games++;
    e.blunders += blundersByGame.get(g.id)?.length ?? 0;
  }
  // `analyzed` is ordered newest-first.
  const primaryTimeClass = pickPrimaryTimeClass(analyzed, prefs?.primaryTimeClass ?? null);
  const timeClassPinned = !!prefs?.primaryTimeClass && primaryTimeClass === prefs.primaryTimeClass;

  // Rating follows the time control actually in effect — the *inferred* one
  // when nothing is pinned, which is the default case. Using only the pin
  // banded unpinned players on rapid while their evidence window was some
  // other class, and disagreed with how fundamentals bands the same player.
  let { rating, source: ratingSource } = ratingFor(accounts, primaryTimeClass);
  if (!rating && recentRatings.length) {
    const rs = recentRatings.map((g) => g.myRating).filter((r): r is number => r !== null);
    if (rs.length) {
      rating = Math.round(rs.reduce((a, b) => a + b, 0) / rs.length);
      ratingSource = "recent games";
    }
  }

  /* ---- recent window in the primary time class: the plan's evidence ---- */
  const classGames = analyzed.filter((g) => timeClassKey(g.timeClass) === primaryTimeClass);
  const windowGames = classGames.slice(0, PLAN_WINDOW_GAMES); // analyzed is playedAt desc
  const windowBlunders = windowGames.flatMap((g) => blundersByGame.get(g.id) ?? []);
  const windowCounts = countTags(windowBlunders);
  const recent: WindowAggregates = {
    timeClass: primaryTimeClass,
    games: windowGames.length,
    blunders: windowBlunders.length,
    blundersPerGame: windowGames.length ? windowBlunders.length / windowGames.length : 0,
    tagCounts: windowCounts.tagCounts,
    phaseCounts: windowCounts.phaseCounts,
    medianTimeSpent: median(
      windowBlunders.map((b) => b.timeSpent).filter((t): t is number => t !== null),
    ),
  };

  const openingClusters = computeOpeningClusters(
    classGames.map((g) => ({
      opening: g.opening,
      blunders: blundersByGame.get(g.id)?.length ?? 0,
    })),
  );

  return {
    rating,
    ratingSource,
    gamesAnalyzed: analyzed.length,
    blunderCount: myBlunders.length,
    blundersPerGame: analyzed.length ? myBlunders.length / analyzed.length : 0,
    tagCounts,
    phaseCounts,
    severityCounts,
    openingClusters,
    medianTimeSpent: median(times),
    byTimeClass,
    primaryTimeClass,
    timeClassPinned,
    recent,
    lowData: recent.games < MIN_GAMES_FOR_PLAN || recent.blunders < MIN_BLUNDERS_FOR_PLAN,
  };
}
