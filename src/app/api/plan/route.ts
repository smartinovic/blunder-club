import { eq, gt, isNotNull, or, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { games, plans } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { activeGames } from "@/lib/games-scope";
import { computeAggregates } from "@/lib/aggregates";
import { generatePlan } from "@/lib/plan";

/**
 * Games played (and analyzed) since the plan was made — its measurement
 * window. Restricted to the plan's own time control, because that is what
 * evaluateTargets grades on: counting every class here would show "20 games
 * in" on the plan page while the report still said "8/10".
 */
async function gamesSincePlan(
  userId: string,
  generatedAt: Date | null,
  timeClass: string | null,
): Promise<number> {
  if (!generatedAt) return 0;
  const classFilter =
    timeClass === null
      ? undefined
      : timeClass === "other"
        ? or(isNull(games.timeClass), eq(games.timeClass, "other"))
        : eq(games.timeClass, timeClass);
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(games)
    .where(
      activeGames(userId, isNotNull(games.analyzedAt), gt(games.playedAt, generatedAt), classFilter),
    );
  return row?.n ?? 0;
}

/** The time control a stored plan was built from. */
function basisTimeClass(content: unknown): string | null {
  const basis = (content as { basis?: { timeClass?: string | null } } | null)?.basis;
  return basis?.timeClass ?? null;
}

/** A low-data plan has no measurable target to protect (only cadence). */
function isLowData(content: unknown): boolean {
  return (content as { basis?: { lowData?: boolean } } | null)?.basis?.lowData === true;
}

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  const [row] = await db.select().from(plans).where(eq(plans.userId, userId));
  return Response.json({
    plan: row?.content ?? null,
    generatedAt: row?.generatedAt ?? null,
    gamesSincePlan: await gamesSincePlan(
      userId,
      row?.generatedAt ?? null,
      basisTimeClass(row?.content),
    ),
  });
}

/**
 * Generating a plan starts its measurement period: progress.ts only grades it
 * on games played after `generatedAt`.
 *
 * That makes automatic regeneration destructive. Analysis always runs after
 * the games were played, so re-generating on every analysis run pushed the
 * baseline past every game the user owns and the targets could never be
 * judged — the plan→progress loop looked implemented but was unreachable.
 * `auto` requests therefore only seed a first plan; replacing one is an
 * explicit act.
 */
export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;

  let auto = false;
  try {
    const body = (await req.json()) as { auto?: unknown };
    auto = body?.auto === true;
  } catch {
    // No body: an explicit rebuild from the UI.
  }

  const [existing] = await db.select().from(plans).where(eq(plans.userId, userId));
  // A plan built from too little data says so and carries no measurable
  // target, so replacing it costs nothing — and without this a first session
  // (quick-start analyzes 5 games) is stuck on "too few to call a pattern"
  // forever: the backfilled games were all played *before* it, so the
  // "time for a new plan" nudge never fires either.
  if (auto && existing && !isLowData(existing.content)) {
    return Response.json({
      plan: existing.content,
      generatedAt: existing.generatedAt,
      kept: true,
      gamesSincePlan: await gamesSincePlan(
        userId,
        existing.generatedAt,
        basisTimeClass(existing.content),
      ),
    });
  }

  const agg = await computeAggregates(userId);
  if (agg.gamesAnalyzed === 0) {
    return Response.json(
      { error: "No analyzed games yet — sync and analyze first" },
      { status: 400 },
    );
  }
  const content = generatePlan(agg);
  const generatedAt = new Date();
  await db
    .insert(plans)
    .values({ userId, content, generatedAt })
    .onConflictDoUpdate({ target: plans.userId, set: { content, generatedAt } });
  return Response.json({ plan: content, generatedAt, kept: false, gamesSincePlan: 0 });
}
