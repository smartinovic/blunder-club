# Blunder Club

Full-stack chess training app: sync your chess.com / lichess games, find every
blunder with Stockfish running in your browser, train on your own mistakes with
spaced repetition, and follow a weekly plan generated for your rating and your
actual weaknesses.

**Driving goal, feature map, and product principles: [PRODUCT.md](./PRODUCT.md)**

## Architecture

- **Next.js 16** (App Router, Turbopack) on Vercel
- **Clerk** — auth (`src/proxy.ts` requires sign-in for the app pages and every
  API route; the landing, method, credits and privacy pages are public)
- **Postgres + Drizzle** — games, blunders, SRS state, plans
  (`src/lib/schema.ts`); Neon in production, Docker Postgres locally
- **Stockfish 18 WASM** (lite single-thread build in `public/engine/`) runs in
  Web Workers in the user's browser; tagged blunders are POSTed back and stored
  server-side. Heavy compute costs the server nothing.
- **Sync** (`src/lib/platforms.ts`) — chess.com and lichess public APIs,
  incremental since last sync, server-side.
- **Analyzer** (`src/lib/analysis/`) — walks each game, evals every position
  (80k nodes), flags moves losing ≥200cp from a playable position, tags each
  blunder (hung piece, missed threat, missed tactic, snap move, time pressure,
  phase, severity). Ported from the original Python pipeline, kept in
  `reference/analyze.py`, and checked against it with `test/port-check.ts`.
- **Plan engine** (`src/lib/plan.ts`) — rating band × mistake profile → focus
  areas, habit rule, weekly schedule, measurable targets. Research grounding on
  `/method` (Charness deliberate-practice study, Woodpecker Method, Heisman,
  time-control guidance).
- **Fundamentals** (`src/lib/fundamentals.ts`, `/fundamentals`) — 16 must-know
  positions (basic mates, K+P opposition, the square rule, Lucena, Philidor,
  finishing attacks, holding draws, converting imbalances) played out to the
  end against the in-browser engine; win the won ones, hold the drawn ones.
  Engine eval detects a thrown win/draw immediately; mastery per position
  stored in the `fundamentals` table; recommendations follow the user's rating
  band. Every position was checked with Stockfish before shipping, and
  `test/unit/fundamentals.test.ts` replays each taught line legally.
- **Progress** (`src/lib/progress.ts`, Report page) — blunders/game trend in
  20-game stretches, deck accuracy from `training_log`, and automatic checking
  against the plan's targets.
- **Drills** (`src/lib/drills.ts`, `/drills`) — woodpecker training on curated
  puzzle sets: 11 weakness categories × 4 rating bands × 60 puzzles, selected
  from the lichess open puzzle database (CC0, 6.1M puzzles, filtered by
  popularity, number of plays and rating deviation). The player's blunder
  profile ranks which categories are "your weakness"; each set is cycled with
  per-cycle accuracy and time tracked (`drills` table).
- **Limits** — every API route is scoped to the signed-in user; sync and
  account linking are rate-limited per user, and each user keeps at most
  4,000 stored games (`MAX_STORED_GAMES`). Training results and drill
  sessions are not capped or rate-limited yet.

## Local development

```bash
docker run -d --name blunderclub-pg -p 127.0.0.1:54329:5432 \
  -e POSTGRES_PASSWORD=localdev -e POSTGRES_DB=blunderclub postgres:16-alpine
pnpm install
npx clerk@latest init        # keyless dev Clerk instance -> .env.local
pnpm exec drizzle-kit push   # create tables
pnpm dev
```

`.env.local` needs `DATABASE_URL` (see above), Clerk keys (written by
`clerk init`), and the sign-in/up URL vars.

Clerk test login for e2e: any `*+clerk_test@example.com` email, verification
code `424242`.

### Tests

```bash
pnpm test       # vitest unit suite — analyzer, SRS, payload validation,
                # platform fetchers, sync watermark/backfill, plan, progress
pnpm test:e2e   # starts the dev server itself; needs the docker Postgres up
```

The unit suite needs no database or network (platform fetchers run against
stubbed responses), so it is the fast feedback loop; the e2e suite below
covers the rendered app.

#### E2E tests (Playwright, desktop + mobile)

Two projects run the same suite: `desktop` (Chrome 1280×800) and `mobile`
(Pixel 7 emulation). Auth happens once in `e2e/global.setup.ts` through the
real sign-in UI (test user `e2e+clerk_test@example.com`) and is reused via
`storageState`. Coverage: dashboard, train (a real board move judged +
reveal path), drills, fundamentals, plan, report — plus a no-horizontal-scroll
assertion on every page, which is what catches mobile layout regressions.

## Deploy

Vercel project with the **Clerk** and **Neon** marketplace integrations
(`vercel integration add clerk` / `neon`). Deploys are git-connected: pushing
to `main` builds and promotes to production automatically.

**The build is the gate.** `vercel.json` sets the build command to
`pnpm lint && pnpm test && pnpm build`, so a lint error or a failing unit test
fails the deployment and production keeps serving the last good build. CI
(`.github/workflows/ci.yml`) runs the same checks plus a typecheck on every push
and pull request, but it is the build command that actually stops a broken
deploy.

> **There are two databases.** `.env.local` holds a *local* docker Postgres
> (`127.0.0.1:54329`); production runs on Neon. `drizzle-kit push` only ever
> touches the one `DATABASE_URL` it is handed, so a schema change pushed
> locally is **not** in production. Shipping the code without pushing the
> schema takes the live app down with `column ... does not exist` 500s the
> moment a route selects the new column.

Schema changes are migration files, not ad-hoc pushes. After editing
`src/lib/schema.ts`:

```bash
pnpm db:generate                 # writes drizzle/NNNN_*.sql from the schema diff
pnpm db:migrate                  # applies pending migrations to the local DB

vercel env pull .env.production.local --environment=production --yes   # gitignored
set -a; source .env.production.local; set +a
DATABASE_URL="$DATABASE_URL_UNPOOLED" pnpm db:migrate   # production, direct connection
git push origin main             # only after the schema is live
```

Additive column/index changes are safe to apply before the code ships (old
code ignores them), which is why the schema goes first. Write migrations to be
idempotent (`IF NOT EXISTS`, constraint adds wrapped in a `DO` block that
swallows `duplicate_object`) — `drizzle/0000_baseline.sql` is written that way
because both databases predate migrations and had to be stamped in place.

Data backfills (`scripts/`) likewise need running against the production
`DATABASE_URL` — running them locally only fixes local rows.

## Credits

Chess pieces: **cburnett** set by Colin M.L. Burnett, used under the
[GPL v2 or later](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) (also
offered under CC BY-SA 3.0), as used by lichess (`public/pieces/cburnett/`).
Engine: unmodified Stockfish 18 WebAssembly build from stockfish.js 18.0.8
(GPL v3); licence and source directions in `public/engine/`, credits at
`/credits`. Drill puzzles: the [lichess open puzzle database](https://database.lichess.org/#puzzles)
(CC0). Board themes reference the classic lichess brown and tournament green
palettes.

## Positioning

Woodpecker-style sites (ChessWoodie, Peck) cycle generic puzzle sets. Blunder
Club's deck is built from the user's own games — with clock data, so it can tag
process failures (snap moves, time trouble) that puzzle sites can't see — and
the training plan targets those patterns.

## Licence

Blunder Club is free software under the GNU General Public License v3 or later
(see [LICENSE](LICENSE)); it ships Stockfish, which is GPL v3.
