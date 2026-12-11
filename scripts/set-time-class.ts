// Pin a user's primary time control and rebuild their plan around it —
// the same work POST /api/prefs + POST /api/plan do, for when the change
// needs applying without a browser session.
//
// Usage: DATABASE_URL=... pnpm dlx tsx scripts/set-time-class.ts <userId> <timeClass>

import { db } from "../src/lib/db";
import { plans, userPrefs } from "../src/lib/schema";
import { computeAggregates } from "../src/lib/aggregates";
import { generatePlan } from "../src/lib/plan";

async function main() {
  const [userId, timeClass] = process.argv.slice(2);
  if (!userId || !timeClass) {
    throw new Error("usage: set-time-class.ts <userId> <timeClass>");
  }

  await db
    .insert(userPrefs)
    .values({ userId, primaryTimeClass: timeClass, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: userPrefs.userId,
      set: { primaryTimeClass: timeClass, updatedAt: new Date() },
    });
  console.log(`pinned primary time class: ${timeClass}`);

  const agg = await computeAggregates(userId);
  console.log(
    `profile: primary=${agg.primaryTimeClass} pinned=${agg.timeClassPinned} ` +
      `window=${agg.recent.games} games / ${agg.recent.blunders} blunders ` +
      `(${agg.recent.blundersPerGame.toFixed(2)}/game) lowData=${agg.lowData}`,
  );
  if (agg.gamesAnalyzed === 0) throw new Error("no analyzed games for this user");

  const content = generatePlan(agg);
  const generatedAt = new Date();
  await db
    .insert(plans)
    .values({ userId, content, generatedAt })
    .onConflictDoUpdate({ target: plans.userId, set: { content, generatedAt } });

  console.log(`\nheadline: ${content.headline}`);
  console.log(`basis: ${JSON.stringify(content.basis)}`);
  console.log(`focus: ${content.focusAreas.map((f) => f.title).join(" · ")}`);
  console.log(`habit: ${content.habitRule.title}`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
