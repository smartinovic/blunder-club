import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { SignUpButton } from "@clerk/nextjs";

export default async function Home() {
  const { userId } = await auth();
  if (userId) redirect("/dashboard");

  return (
    <div className="mx-auto max-w-2xl">
      <section className="pt-10 pb-12">
        <h1 className="text-4xl leading-tight">
          Train on the only puzzles that matter: your own mistakes.
        </h1>
        <p className="mt-4 text-lg text-ink-2">
          Blunder Club syncs your chess.com and lichess games, runs every move
          through Stockfish, and turns your blunders into a spaced-repetition
          deck — plus a training plan built for your rating and your actual
          weaknesses.
        </p>
        <div className="mt-6">
          <SignUpButton mode="modal">
            <button className="btn btn-primary text-base">Create your club card</button>
          </SignUpButton>
        </div>
      </section>

      <section className="pb-12">
        <h2 className="text-xl">Why not just grind puzzles?</h2>
        <p className="mt-3 text-sm text-ink-2">
          Woodpecker-style trainers cycle you through someone else&apos;s puzzle set. That builds
          pattern recognition — but the patterns that cost you rating are yours: the knight you
          didn&apos;t see, the threat you ignored, the move you fired off in three seconds with
          eight minutes on the clock. A generic puzzle site can&apos;t see any of that, because it
          has never seen your games or your clock. Blunder Club builds the deck from your own
          losses, tags the habit behind each mistake, and schedules the work — so every rep fixes
          something you actually do.
        </p>
      </section>

      <section className="grid gap-4 pb-16 sm:grid-cols-3">
        {[
          {
            n: "1",
            t: "Sync",
            d: "Link your chess.com or lichess username. New games pull in with one click — no passwords needed, it's all public data.",
          },
          {
            n: "2",
            t: "Analyze",
            d: "Stockfish runs in your browser and flags every move that threw away 2+ pawns of eval, with clocks, phases, and mistake tags.",
          },
          {
            n: "3",
            t: "Train",
            d: "Your blunders come back as puzzles until you'd never play them again — and a weekly plan targets the patterns behind them.",
          },
        ].map((s) => (
          <div key={s.n} className="card">
            <div className="mono text-sm text-ink-3">{s.n}</div>
            <h3 className="mt-1 text-lg">{s.t}</h3>
            <p className="mt-2 text-sm text-ink-2">{s.d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
