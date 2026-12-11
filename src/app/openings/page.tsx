import OpeningsPlayer from "@/components/openings-player";
import { SRS_INTERVALS } from "@/lib/srs";

export const metadata = { title: "Openings — Blunder Club" };

// From the scheduler itself, so the explanation can't drift from the app.
const ladder = SRS_INTERVALS.join(" → ");

export default function OpeningsPage() {
  return (
    <div>
      <h1 className="mb-3 text-lg md:mb-6 md:text-2xl">Openings</h1>
      <OpeningsPlayer />
      <section className="mt-10 border-t pt-5 text-sm text-ink-2" style={{ borderColor: "var(--line)" }}>
        <h2 className="text-sm font-semibold text-ink">How much opening study is enough</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4">
          <li>
            Below ~1400 games are decided by hung pieces and missed tactics far more often than
            by opening knowledge. Coaches typically give openings a small slice of study time, so a few minutes a day
            here is plenty.
          </li>
          <li>
            Pick one repertoire per colour and keep it for months. Learn to <i>defend</i> the
            common traps; don&apos;t build your games around setting them.
          </li>
          <li>
            Lines here are short on purpose: at this level most games leave theory by move 6–8,
            and the ideas carry you further than the next five moves would.
          </li>
          <li>
            Learning a line is free practice. Once you have played it cleanly from memory it
            comes back after <b className="mono">{ladder}</b> days; a slip brings it back
            tomorrow.
          </li>
          <li>
            &ldquo;You left it at…&rdquo; is read from your synced games: the first move where
            your game and the line parted ways, and who left first.
          </li>
        </ul>
      </section>
    </div>
  );
}
