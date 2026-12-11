import { eq, isNotNull, asc } from "drizzle-orm";
import { db } from "./db";
import { blunders, games, plans, srs, trainingLog, userPrefs } from "./schema";
import { activeBlunders, activeGames, activeSrs } from "./games-scope";
import { pickPrimaryTimeClass, timeClassKey } from "./aggregates";
import type { PlanContent, PlanTarget } from "./plan";
import { todayFor } from "./user-day";

const BUCKET_SIZE = 20;
// A plan target is only judged once this many post-plan games exist —
// fewer is noise, and zero would mean grading the plan on its own inputs.
const MIN_OBSERVED_GAMES = 10;
// Share-of-blunders targets additionally need a few blunders to divide by —
// one snap move out of two blunders is not a 50% habit.
const MIN_OBSERVED_BLUNDERS = 5;

export type ProgressBucket = {
  label: string; // end date of the bucket
  games: number;
  blundersPerGame: number;
  snapPct: number;
  giveawayPct: number;
};

export type TargetProgress = {
  key: string;
  metric: string;
  baseline: string;
  now: string;
  goal: string;
  onTrack: boolean;
  // Not enough games played since the plan was generated to judge yet.
  pending: boolean;
  gamesSince: number;
};

export type Progress = {
  buckets: ProgressBucket[];
  bucketTimeClass: string | null;
  deck: { total: number; retired: number; dueToday: number; unseen: number };
  accuracy: {
    last7d: { right: number; total: number };
    allTime: { right: number; total: number };
    firstTry: { right: number; total: number };
    review: { right: number; total: number };
  };
  targets: TargetProgress[];
  planGeneratedAt: string | null;
};

function pct(n: number, d: number): number {
  return d ? Math.round((100 * n) / d) : 0;
}

type GameStats = { count: number; snap: number; give: number };

export type ObservedGame = {
  timeClass: string | null;
  playedAt: Date | null;
  stats: GameStats | null;
};

/**
 * Judge plan targets against games played AFTER the plan was generated, in
 * the plan's own time control — never against the data the plan came from.
 */
export function evaluateTargets(
  planTargets: PlanTarget[],
  basisTimeClass: string | null,
  generatedAt: Date,
  games: ObservedGame[],
): TargetProgress[] {
  const observed = games.filter(
    (g) =>
      timeClassKey(g.timeClass) === (basisTimeClass ?? "other") &&
      g.playedAt !== null &&
      g.playedAt > generatedAt,
  );
  let count = 0;
  let snap = 0;
  let give = 0;
  for (const g of observed) {
    if (g.stats) {
      count += g.stats.count;
      snap += g.stats.snap;
      give += g.stats.give;
    }
  }
  const gamesSince = observed.length;
  const pending = gamesSince < MIN_OBSERVED_GAMES;
  const nowFor = (key: string): number | null => {
    if (key === "blunders_per_game")
      return gamesSince ? Math.round((10 * count) / gamesSince) / 10 : null;
    if (key === "snap_share") return pct(snap, count);
    if (key === "giveaway_share") return pct(give, count);
    return null;
  };

  const out: TargetProgress[] = [];
  for (const t of planTargets) {
    // Old plans stored targets without keys — fall back to name prefixes.
    const key =
      t.key ??
      (t.metric.startsWith("Blunders per game")
        ? "blunders_per_game"
        : t.metric.startsWith("Snap-move share")
          ? "snap_share"
          : t.metric.startsWith("Giveaway share")
            ? "giveaway_share"
            : "cadence");
    if (key === "cadence") continue;
    const goal = parseFloat(t.goal);
    if (Number.isNaN(goal)) continue;
    const isShare = key === "snap_share" || key === "giveaway_share";
    const targetPending = pending || (isShare && count < MIN_OBSERVED_BLUNDERS);
    const now = targetPending ? null : nowFor(key);
    out.push({
      key,
      metric: t.metric,
      baseline: t.current,
      now: now === null ? "—" : isShare ? `${now}%` : String(now),
      goal: t.goal,
      onTrack: now !== null && now <= goal,
      pending: targetPending,
      gamesSince,
    });
  }
  return out;
}

export async function computeProgress(userId: string): Promise<Progress> {
  const weekAgo = new Date(Date.now() - 7 * 86400000);
  const today = await todayFor(userId);

  const [analyzedGames, myBlunders, srsRows, logRows, [planRow], [prefs]] = await Promise.all([
    db
      .select({ id: games.id, playedAt: games.playedAt, timeClass: games.timeClass })
      .from(games)
      .where(activeGames(userId, isNotNull(games.analyzedAt)))
      .orderBy(asc(games.playedAt)),
    db
      .select({ gameId: blunders.gameId, tags: blunders.tags })
      .from(blunders)
      .where(activeBlunders(userId)),
    db.select().from(srs).where(activeSrs(userId)),
    db
      .select({
        correct: trainingLog.correct,
        createdAt: trainingLog.createdAt,
        kind: trainingLog.kind,
        isReview: trainingLog.isReview,
      })
      .from(trainingLog)
      .where(eq(trainingLog.userId, userId)),
    db.select().from(plans).where(eq(plans.userId, userId)),
    db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
  ]);

  const byGame = new Map<string, GameStats>();
  for (const b of myBlunders) {
    const e = byGame.get(b.gameId) ?? { count: 0, snap: 0, give: 0 };
    e.count++;
    const tags = b.tags ?? [];
    if (tags.includes("snap_move")) e.snap++;
    if (tags.includes("hung_piece") || tags.includes("missed_opponent_threat")) e.give++;
    byGame.set(b.gameId, e);
  }

  /* ---- trend buckets: one time control only — mixing bullet into a rapid
     trend makes a player look worse for playing faster games. Same choice as
     the plan so the trend and the plan can never disagree. ---- */
  const bucketTimeClass = pickPrimaryTimeClass(
    [...analyzedGames].reverse(), // analyzedGames is oldest-first here
    prefs?.primaryTimeClass ?? null,
  );
  const trendGames = analyzedGames.filter((g) => timeClassKey(g.timeClass) === bucketTimeClass);

  const buckets: ProgressBucket[] = [];
  for (let i = 0; i < trendGames.length; i += BUCKET_SIZE) {
    const chunk = trendGames.slice(i, i + BUCKET_SIZE);
    if (buckets.length && chunk.length < 5) break; // ignore tiny trailing bucket
    let count = 0;
    let snap = 0;
    let give = 0;
    for (const g of chunk) {
      const e = byGame.get(g.id);
      if (e) {
        count += e.count;
        snap += e.snap;
        give += e.give;
      }
    }
    const end = chunk[chunk.length - 1].playedAt;
    buckets.push({
      label: end ? end.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "?",
      games: chunk.length,
      blundersPerGame: Math.round((10 * count) / chunk.length) / 10,
      snapPct: pct(snap, count),
      giveawayPct: pct(give, count),
    });
  }
  const recentBuckets = buckets.slice(-12);

  /* ---- deck state ---- */
  const retired = srsRows.filter((s) => s.retired).length;
  const dueToday = srsRows.filter((s) => !s.retired && s.dueOn !== null && s.dueOn <= today).length;
  const unseen = myBlunders.length - srsRows.length;

  /* ---- training accuracy: reveals are not attempts, and first sights are
     not the same evidence as scheduled reviews ---- */
  const attempts = logRows.filter((l) => l.kind !== "revealed");
  const recentLog = attempts.filter((l) => l.createdAt && l.createdAt >= weekAgo);
  const firstTry = attempts.filter((l) => !l.isReview);
  const review = attempts.filter((l) => l.isReview);
  const acc = (rows: { correct: boolean }[]) => ({
    right: rows.filter((l) => l.correct).length,
    total: rows.length,
  });
  const accuracy = {
    last7d: acc(recentLog),
    allTime: acc(attempts),
    firstTry: acc(firstTry),
    review: acc(review),
  };

  /* ---- plan targets: measured ONLY on games played after the plan ---- */
  const plan = planRow?.content as PlanContent | undefined;
  const generatedAt = planRow?.generatedAt ?? null;
  const targets: TargetProgress[] =
    plan?.targets && generatedAt
      ? evaluateTargets(
          plan.targets as PlanTarget[],
          plan.basis?.timeClass ?? bucketTimeClass,
          generatedAt,
          analyzedGames.map((g) => ({
            timeClass: g.timeClass,
            playedAt: g.playedAt,
            stats: byGame.get(g.id) ?? null,
          })),
        )
      : [];

  return {
    buckets: recentBuckets,
    bucketTimeClass,
    deck: { total: myBlunders.length, retired, dueToday, unseen },
    accuracy,
    targets,
    planGeneratedAt: generatedAt ? generatedAt.toISOString() : null,
  };
}
