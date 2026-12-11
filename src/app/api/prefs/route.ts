import { desc, eq, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { games, userPrefs } from "@/lib/schema";
import { activeGames } from "@/lib/games-scope";
import { requireUser } from "@/lib/auth";
import { pickPrimaryTimeClass, timeClassKey } from "@/lib/aggregates";

/** The chosen (or inferred) primary time class, plus the options to pick from. */
export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;

  const [analyzed, [prefs]] = await Promise.all([
    db
      .select({ timeClass: games.timeClass, playedAt: games.playedAt })
      .from(games)
      .where(activeGames(userId, isNotNull(games.analyzedAt)))
      .orderBy(desc(games.playedAt)),
    db.select().from(userPrefs).where(eq(userPrefs.userId, userId)),
  ]);

  const counts = new Map<string, { analyzed: number; newest: Date | null }>();
  for (const g of analyzed) {
    const k = timeClassKey(g.timeClass);
    const e = counts.get(k) ?? { analyzed: 0, newest: null };
    e.analyzed++;
    if (g.playedAt && (!e.newest || g.playedAt > e.newest)) e.newest = g.playedAt;
    counts.set(k, e);
  }

  return Response.json({
    primaryTimeClass: pickPrimaryTimeClass(analyzed, prefs?.primaryTimeClass ?? null),
    pinned: prefs?.primaryTimeClass ?? null,
    options: [...counts.entries()]
      .map(([timeClass, v]) => ({
        timeClass,
        analyzed: v.analyzed,
        newest: v.newest?.toISOString() ?? null,
      }))
      .sort((a, b) => b.analyzed - a.analyzed),
  });
}

/** Pin the time control to train for, or clear it back to inference. */
export async function PUT(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const body = (await req.json()) as { primaryTimeClass?: unknown };
  const value = body.primaryTimeClass;
  if (value !== null && (typeof value !== "string" || !/^[a-z0-9_-]{1,20}$/i.test(value))) {
    return Response.json({ error: "Invalid time class" }, { status: 400 });
  }

  await db
    .insert(userPrefs)
    .values({ userId, primaryTimeClass: value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: userPrefs.userId,
      set: { primaryTimeClass: value, updatedAt: new Date() },
    });

  return Response.json({ primaryTimeClass: value });
}
