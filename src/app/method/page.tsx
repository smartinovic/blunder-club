import { METHOD_PRINCIPLES } from "@/lib/plan";

export const metadata = { title: "The method — Blunder Club" };

export default function MethodPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl">The method</h1>
      <p className="mt-3 text-ink-2">
        Blunder Club is not a puzzle site with your name on it — it&apos;s a training loop built
        on what actually predicts improvement. Every plan the app generates follows five
        principles from chess-improvement research and coaching practice:
      </p>
      <div className="mt-6 flex flex-col gap-4">
        {METHOD_PRINCIPLES.map((m, i) => (
          <div key={m.principle} className="card">
            <div className="mono text-xs text-ink-3">{i + 1}</div>
            <h2 className="mt-1 text-lg">{m.principle}</h2>
            <p className="mt-2 text-sm text-ink-2">{m.detail}</p>
            <p className="mt-3 text-xs text-ink-3">
              <a href={m.url} target="_blank" rel="noopener noreferrer" className="font-medium" style={{ color: "var(--accent)" }}>
                {m.source} →
              </a>
            </p>
          </div>
        ))}
      </div>
      <p className="mt-6 text-sm text-ink-2">
        The pipeline: your games sync from chess.com and lichess, Stockfish flags every move
        that lost two pawns of eval or more from a playable position, each blunder gets tagged
        with the pattern behind it (hung piece, missed threat, snap move, time pressure…), and
        the deck plus the weekly plan are rebuilt from that evidence. The engine never tells
        you what to think — it tells you where your thinking failed.
      </p>
      <p className="mt-3 text-sm text-ink-2">
        Training comes in focused decks — everything, giveaways, missed tactics, won positions
        you threw away, endgames, openings — so a session can target exactly the focus area
        your plan names. The Report&apos;s Progress section tracks blunders per game over time
        and checks you against the plan&apos;s targets, so the loop closes: play, sync, see the
        trend move.
      </p>

      <h2 className="mt-8 text-lg">What this is not</h2>
      <p className="mt-2 text-sm text-ink-2">
        Every good study guide — chess.com&apos;s rating-banded plans, the popular
        beginner-to-intermediate guides, the classic improvement books — is a{" "}
        <b>syllabus</b>: here are the motifs, here are the endgames, here is roughly what to
        study at your level. They are right, and they all contain the same instruction:{" "}
        <i>analyse your own games and work on what is costing you points</i>. That instruction
        is the hard part, and it is the part they leave to you.
      </p>
      <p className="mt-3 text-sm text-ink-2">
        This app does that step and nothing else. It is not a curriculum with your name printed
        on it — it is a <b>diagnosis</b>: the specific positions where your thinking failed,
        counted, tagged, ranked by how much they actually cost you, and turned into the smallest
        set of things worth practising next. A syllabus can tell you deflection exists. Only
        your own games can tell you that you miss it, how often, in which time control, and
        whether last month&apos;s work changed it.
      </p>
      <p className="mt-3 text-sm text-ink-2">
        The corollary is that the app is honest about small samples. A profile built from three
        games says so instead of inventing three confident focus areas, targets are graded only
        on games played after the plan was made, and openings are ranked by blunders per game
        rather than raw counts, so the opening you play most does not automatically look like
        your worst.
      </p>
    </div>
  );
}
