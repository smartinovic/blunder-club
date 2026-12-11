// Backfill: positions mastered before re-verification existed have no place
// on the ladder, so they would never come back. Put each on rung 1, due one
// interval after it was mastered (or today, if that date has passed).
//
// Usage: DATABASE_URL=... pnpm dlx tsx scripts/seed-fundamental-schedule.ts [--dry-run]

import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { db } from "../src/lib/db";
import { fundamentals } from "../src/lib/schema";
import { FUNDAMENTAL_INTERVALS } from "../src/lib/srs";

const DRY = process.argv.includes("--dry-run");

async function main() {
  const rows = await db
    .select()
    .from(fundamentals)
    .where(and(isNotNull(fundamentals.completedAt), isNull(fundamentals.dueOn)));

  const today = new Date().toISOString().slice(0, 10);
  let updated = 0;
  for (const r of rows) {
    if (r.secured) continue;
    const from = r.completedAt ?? new Date();
    const due = new Date(from.getTime() + FUNDAMENTAL_INTERVALS[0] * 86400000)
      .toISOString()
      .slice(0, 10);
    const dueOn = due < today ? today : due;
    console.log(
      `${DRY ? "[dry] " : ""}${r.userId.slice(0, 12)}… ${r.positionId.padEnd(20)} mastered ${from
        .toISOString()
        .slice(0, 10)} -> recheck ${dueOn}`,
    );
    if (!DRY) {
      await db
        .update(fundamentals)
        .set({ reps: 1, dueOn })
        .where(
          and(eq(fundamentals.userId, r.userId), eq(fundamentals.positionId, r.positionId)),
        );
    }
    updated++;
  }
  console.log(`${updated} mastered position(s) ${DRY ? "would be" : ""} scheduled`);
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
