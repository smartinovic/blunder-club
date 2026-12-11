import Link from "next/link";
import Trainer from "@/components/trainer";
import { SRS_INTERVALS } from "@/lib/srs";

// The intervals come from the scheduler itself so this explanation can never
// drift from what the app actually does.
const ladder = SRS_INTERVALS.join(" → ");

export default function TrainPage() {
  return (
    <div>
      <h1 className="mb-3 text-lg md:mb-6 md:text-2xl">Train</h1>
      <Trainer />
      <section className="mt-10 border-t pt-5 text-sm text-ink-2" style={{ borderColor: "var(--line)" }}>
        <h2 className="text-sm font-semibold text-ink">How this deck decides what you see</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4">
          <li>
            Every position here is a move from one of your own games where the engine says you
            threw away at least two pawns of advantage.
          </li>
          <li>
            Get one right and it goes away for longer each time — <b className="mono">{ladder}</b>{" "}
            days. Clear the whole ladder and the puzzle retires for good.
          </li>
          <li>
            Get one wrong and it&apos;s back tomorrow, dropped two rungs down the ladder rather
            than all the way to the start — one slip shouldn&apos;t erase months of work.
          </li>
          <li>
            Any move the engine rates as good as its own counts as correct, not just the single
            move it happened to pick. <b>Show answer</b> schedules the puzzle like a miss, but is
            left out of your accuracy on the{" "}
            <Link href="/report" className="font-medium" style={{ color: "var(--accent)" }}>
              report
            </Link>
            .
          </li>
        </ul>
      </section>
    </div>
  );
}
