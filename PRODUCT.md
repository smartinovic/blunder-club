# Blunder Club — Product

**Live:** https://blunder-club.vercel.app

## Driving goal

**Turn a player's own games into the most efficient training they can do.**

Generic chess training gives everyone the same puzzles and the same advice.
Blunder Club starts from the only dataset that is actually about you — the
games you played, the clock you burned, the pieces you hung — and builds the
entire training loop from it. Every feature answers one question: *what does
this player's history say they should work on next, and how do we make that
work stick?*

The product bet (grounded on `/method` and its sources): improvement comes
from deliberate study over play volume (Charness), spaced pattern repetition
(Woodpecker), and your own games as the syllabus (Heisman) — so the app
automates exactly that pipeline and nothing else.

## The loop

```
play → sync → engine analysis → diagnosis → targeted training → progress → play
```

1. **Sync** — link a chess.com and/or lichess username; games import
   incrementally (paginated, watermarked on game timestamps so truncated
   responses never skip games), with an on-demand history import of up to the
   1,500 most recent games. Coverage is always visible (per-type
   analyzed/imported counts, ✓ when complete).
2. **Analyze** — Stockfish WASM runs in the user's browser (zero server
   compute); every move losing ≥2 pawns of eval from a playable position
   becomes a tagged blunder: hung piece, missed threat, missed tactic,
   missed/allowed mate, snap move, time pressure, phase, severity, opening.
3. **Diagnose** — tags aggregate into a profile: what kind of mistakes, where
   in the game, how bad, under what clock conditions, in which openings.

## Main features

| Feature | What it is | Personalized by |
|---|---|---|
| **Train** | Your blunders replayed as puzzles; spaced repetition on a growing ladder (1 → 3 → 7 → 21 → 60 days, lapses set you back two steps, retirement only after the full ladder); equivalent moves verified by the engine, not just exact matches; focused decks (giveaways, tactics, won positions, endgame, opening) | Literally your games |
| **Drills** | Woodpecker cycling on curated puzzle sets (lichess CC0 DB): 11 categories × 4 rating bands × 60 puzzles; live clock, per-cycle accuracy + time | Categories ranked by your blunder profile; band by your rating |
| **Fundamentals** | 16 must-know positions (mates, K+P opposition, square rule, Lucena, Philidor, finishing attacks, holding draws, converting imbalances) played out to the end vs the engine; win the won, hold the drawn | Recommendations follow your rating band |
| **Openings** | A shallow repertoire for ~1000–1400 (Italian / London for White; 1…e5 with 3…Bc5 and the QGD for Black; the traps that decide games at this level) — learn each line with the reason for every move, then play your side from memory on the deck's SRS ladder; plus a curated list of free courses (Chessable free courses, Hanging Pawns, Naroditsky) matched to each repertoire | Your synced games are matched against the lines: how often you reached each one, and the move where *you* left it versus where your opponents did |
| **Plan** | Weekly schedule, top-3 focus areas with evidence, one habit rule, measurable targets with a frozen baseline; refuses a confident diagnosis below a minimum sample; the time control it trains for is user-selectable | Rating band × recent-window mistake profile (last ~40 games in the player's chosen time control — defaulting to what they've played most recently, not their largest archive); regenerates after each analysis |
| **Report** | Mistake breakdown, phases, severity, opening weakness *rates* (blunders/game with minimum samples, not raw counts), per-time-control stats, blunders/game trend in 20-game stretches (main time control only), deck accuracy split first-sight vs review, plan targets measured only on post-plan games | All of the above |

## Product principles

- **Own data first.** The diagnosis is never generic; if a feature can't be
  driven by the player's history, it must at least be selected by it.
- **Show coverage, don't ask for trust.** Analyzed/imported counts per game
  type, ✓ marks, progress trends — the user can always verify what the app
  actually looked at.
- **The engine is a referee, not a tutor.** It finds where thinking failed
  and defends positions honestly; explanations stay human-sized.
- **Compute belongs to the client.** Analysis runs in the browser; the server
  stores results and serves data. Costs stay flat as users grow.
- **Chess natives only.** Board, pieces, and interactions match what
  lichess/chess.com players already know (cburnett pieces, legal-move dots,
  last-move highlights, tap-tap and drag).

## If this were a product

Blunder Club is not monetized and has no paid plan. These notes are how I
would judge it as a product, written down so the questions stay concrete:

- **Who it is for:** committed improvers, ~900–1800 online rating, playing
  ≥5 games/week on chess.com or lichess — enough volume to generate a real
  personal dataset.
- **Activation event:** first personal blunder trained within the first
  session — the dashboard auto-analyzes the newest handful of games right
  after the first sync to get there fast.
- **Retention loop:** play → sync → new blunders in the deck → due reviews on
  the SRS ladder → plan target check every ~20 games.
- **What to measure:** signup → first-sync rate, first-sync →
  first-trained-puzzle rate, week-2 return rate, deck reviews per active
  week, plan regeneration cadence, churn on linked accounts.
- **Costs:** engine compute is the user's browser; remaining costs are
  Postgres storage (PGNs dominate), platform API bandwidth, Clerk, and
  Vercel. All scale gently with users; none scale with analysis volume.
- **Risks:** the dataset stops feeling fresh if play volume drops;
  improvement plateaus get blamed on the tool; free puzzle sites are the
  substitute.
- **Ops before real users:** a production Clerk instance on a custom domain,
  monitoring beyond the in-app error log, and a backup/restore story for
  Postgres. Shipped already: per-user rate limits on sync and linking, a
  per-user cap on stored games, the in-app error log, data export, deletion,
  and a privacy page.

## Status & horizon

Shipped: the features above, live in production; the ops items above are
still open. Auth is a Clerk dev instance
(fine for personal use; production instance needs a custom domain). Known
next candidates: LLM tagging for `unclassified` blunders, per-user engine
depth settings, and feeding opening deviations into the Plan.
