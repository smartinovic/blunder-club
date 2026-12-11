import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { drillAttempts, drills } from "@/lib/schema";
import { requireUser } from "@/lib/auth";
import { computeAggregates, lightRating } from "@/lib/aggregates";
import {
  DRILL_CATEGORIES,
  bandForRating,
  drillSet,
  recommendDrills,
} from "@/lib/drills";

// GET            -> the drill program: categories ranked by the user's profile
// GET ?category= -> that category's puzzle set (user's band) + progress
export async function GET(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const url = new URL(req.url);
  const category = url.searchParams.get("category");

  const agg = await computeAggregates(userId);
  const band = bandForRating(agg.rating);

  if (category) {
    if (!DRILL_CATEGORIES.some((c) => c.key === category)) {
      return Response.json({ error: "Unknown category" }, { status: 400 });
    }
    const [row] = await db
      .select()
      .from(drills)
      .where(and(eq(drills.userId, userId), eq(drills.category, category)));
    const set = drillSet(category, row?.band ?? band);
    return Response.json({
      band: row?.band ?? band,
      puzzles: set,
      progress: row ?? { cycle: 1, idx: 0, curCorrect: 0, curSeconds: 0, cycles: [] },
    });
  }

  const rows = await db.select().from(drills).where(eq(drills.userId, userId));
  const byCat = new Map(rows.map((r) => [r.category, r]));
  const recs = recommendDrills(agg);
  const program = recs.map((rec) => {
    const meta = DRILL_CATEGORIES.find((c) => c.key === rec.key)!;
    const row = byCat.get(rec.key);
    const setSize = drillSet(rec.key, row?.band ?? band).length;
    return {
      key: rec.key,
      label: meta.label,
      description: meta.description,
      recommended: rec.recommended,
      evidence: rec.evidence,
      setSize,
      cycle: row?.cycle ?? 1,
      idx: row?.idx ?? 0,
      curCorrect: row?.curCorrect ?? 0,
      cycles: row?.cycles ?? [],
    };
  });
  return Response.json({ band, rating: agg.rating, program });
}

// POST { category, correct, seconds } -> record one puzzle result, advance.
export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const { category, correct, seconds, attemptId } = (await req.json()) as {
    category: string;
    correct: boolean;
    seconds: number;
    attemptId?: string;
  };
  if (!DRILL_CATEGORIES.some((c) => c.key === category)) {
    return Response.json({ error: "Unknown category" }, { status: 400 });
  }
  if (typeof correct !== "boolean" || typeof seconds !== "number" || !Number.isFinite(seconds)) {
    return Response.json({ error: "correct and seconds are required" }, { status: 400 });
  }
  const attempt =
    typeof attemptId === "string" && /^[\w-]{8,64}$/.test(attemptId) ? attemptId : null;

  const defaultBand = bandForRating((await lightRating(userId)).rating);

  // Read-modify-write under a row lock so rapid submissions (double events,
  // retries) can't read the same state and overwrite each other.
  const out = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(drills)
      .where(and(eq(drills.userId, userId), eq(drills.category, category)))
      .for("update");

    // Record the attempt first. A replay of *any* earlier attempt (not just
    // the most recent) conflicts here, so progress is never advanced twice.
    if (attempt) {
      const inserted = await tx
        .insert(drillAttempts)
        .values({ attemptId: attempt, userId, category, correct, seconds })
        .onConflictDoNothing({ target: drillAttempts.attemptId })
        .returning({ attemptId: drillAttempts.attemptId });
      if (inserted.length === 0) {
        const cycles = existing?.cycles ?? [];
        return {
          cycle: existing?.cycle ?? 1,
          idx: existing?.idx ?? 0,
          // Replaying the attempt that completed a cycle has to report that,
          // or the client silently skips the cycle-done screen.
          cycleFinished: (existing?.idx ?? 0) === 0 && cycles.length > 0,
          cycles,
        };
      }
    }

    const band = existing?.band ?? defaultBand;
    const setSize = drillSet(category, band).length;
    let cycle = existing?.cycle ?? 1;
    let idx = (existing?.idx ?? 0) + 1;
    let curCorrect = (existing?.curCorrect ?? 0) + (correct ? 1 : 0);
    let curSeconds = (existing?.curSeconds ?? 0) + Math.max(0, Math.min(seconds, 600));
    const cycles = [...(existing?.cycles ?? [])];
    let cycleFinished = false;

    if (idx >= setSize) {
      cycles.push({ correct: curCorrect, total: setSize, seconds: Math.round(curSeconds) });
      cycle += 1;
      idx = 0;
      curCorrect = 0;
      curSeconds = 0;
      cycleFinished = true;
    }

    await tx
      .insert(drills)
      .values({ userId, category, band, cycle, idx, curCorrect, curSeconds, cycles, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [drills.userId, drills.category],
        set: { cycle, idx, curCorrect, curSeconds, cycles, updatedAt: new Date() },
      });

    return { cycle, idx, cycleFinished, cycles };
  });

  return Response.json(out);
}
