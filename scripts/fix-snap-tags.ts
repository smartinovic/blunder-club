// One-off backfill: analyzer v1 double-counted the clock increment in the
// snap-move check (timeSpent already includes it), over-tagging "snap_move"
// in increment games. timeSpent and the game's timeControl are stored, so
// the correct tag is recomputable without re-running the engine.
//
// Usage: set -a; source .env.local; set +a; pnpm dlx tsx scripts/fix-snap-tags.ts [--dry-run]

import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { blunders, games } from "../src/lib/schema";

const DRY = process.argv.includes("--dry-run");

function snapThreshold(timeControl: string | null): number {
  const m = timeControl?.match(/^(\d+)/);
  const base = m ? parseInt(m[1], 10) : 600;
  return base >= 600 ? 5 : base >= 300 ? 3 : base >= 180 ? 2 : 0;
}

async function main() {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error("DATABASE_URL not set");
  const client = postgres(url, { max: 1, prepare: false });
  const db = drizzle(client);

  const rows = await db
    .select({
      id: blunders.id,
      tags: blunders.tags,
      timeSpent: blunders.timeSpent,
      timeControl: games.timeControl,
    })
    .from(blunders)
    .innerJoin(games, eq(blunders.gameId, games.id));

  let fixed = 0;
  for (const r of rows) {
    if (r.timeSpent === null) continue;
    const thresh = snapThreshold(r.timeControl);
    const shouldSnap = thresh > 0 && r.timeSpent <= thresh;
    const tags = r.tags ?? [];
    const hasSnap = tags.includes("snap_move");
    if (shouldSnap === hasSnap) continue;

    let next = shouldSnap ? [...tags, "snap_move"] : tags.filter((t) => t !== "snap_move");
    next = next.filter((t) => t !== "unclassified");
    if (next.length === 0) next = ["unclassified"];

    fixed++;
    console.log(
      `${DRY ? "[dry] " : ""}${r.id}: spent=${r.timeSpent}s tc=${r.timeControl} ` +
        `${hasSnap ? "remove" : "add"} snap_move -> [${next.join(", ")}]`,
    );
    if (!DRY) {
      await db.update(blunders).set({ tags: next }).where(eq(blunders.id, r.id));
    }
  }
  console.log(`${fixed} of ${rows.length} blunders ${DRY ? "would be" : ""} corrected`);
  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
