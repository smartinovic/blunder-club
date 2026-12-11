import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Identity lives in Clerk; every row is keyed by the Clerk user id.

export const linkedAccounts = pgTable(
  "linked_accounts",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    platform: text("platform").notNull(), // 'chesscom' | 'lichess'
    username: text("username").notNull(),
    ratings: jsonb("ratings").$type<Record<string, number>>().default({}),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    // Open backfill gap left by a truncated incremental sync: games between
    // backfillSince (exclusive) and backfillUntil (exclusive) still need fetching.
    backfillSince: timestamp("backfill_since", { withTimezone: true }),
    backfillUntil: timestamp("backfill_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    uniqueIndex("linked_accounts_user_platform").on(t.userId, t.platform),
    check("linked_accounts_platform_check", sql`${t.platform} in ('chesscom', 'lichess')`),
  ],
);

export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    platform: text("platform").notNull(),
    // The account the game was imported under. Without it, relinking a
    // different username on the same platform silently merges two players'
    // games into one profile.
    username: text("username"),
    // Set when the account that owned these games was replaced by a different
    // username. The games stay (and stay exportable) but leave the active
    // profile; relinking that username brings them back.
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    externalId: text("external_id").notNull(),
    url: text("url"),
    pgn: text("pgn").notNull(),
    timeClass: text("time_class"), // rapid | blitz | bullet | classical | daily
    timeControl: text("time_control"),
    color: text("color").notNull(), // 'white' | 'black'
    myRating: integer("my_rating"),
    oppRating: integer("opp_rating"),
    result: text("result").notNull(), // 'win' | 'loss' | 'draw'
    termination: text("termination"),
    opening: text("opening"),
    eco: text("eco"),
    playedAt: timestamp("played_at", { withTimezone: true }),
    moveCount: integer("move_count"),
    analyzedAt: timestamp("analyzed_at", { withTimezone: true }),
    // Provenance of the analysis: engine build, node budget, thresholds, version.
    analyzer: jsonb("analyzer").$type<Record<string, string | number>>(),
    // Set when a submitted analysis was rejected (validation/verification).
    // Such games are excluded from analysis batches so a rejection can never
    // become a permanent re-analyze/re-reject loop. Cleared on success.
    analysisError: text("analysis_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    uniqueIndex("games_user_platform_external").on(t.userId, t.platform, t.externalId),
    index("games_user_analyzed").on(t.userId, t.analyzedAt),
    index("games_user_played").on(t.userId, t.playedAt),
    check("games_platform_check", sql`${t.platform} in ('chesscom', 'lichess')`),
    check("games_color_check", sql`${t.color} in ('white', 'black')`),
    check("games_result_check", sql`${t.result} in ('win', 'loss', 'draw')`),
  ],
);

export const blunders = pgTable(
  "blunders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    ply: integer("ply").notNull(),
    moveNumber: integer("move_number").notNull(),
    fen: text("fen").notNull(),
    oppLastMove: text("opp_last_move"),
    oppLastUci: text("opp_last_uci"),
    playedSan: text("played_san").notNull(),
    playedUci: text("played_uci").notNull(),
    bestSan: text("best_san").notNull(),
    bestUci: text("best_uci").notNull(),
    pv: jsonb("pv").$type<string[]>().default([]),
    evalBefore: integer("eval_before").notNull(), // cp, mover's POV, clamped
    evalAfter: integer("eval_after").notNull(),
    cpLoss: integer("cp_loss").notNull(),
    mateBefore: integer("mate_before"),
    mateAfter: integer("mate_after"),
    clockBefore: real("clock_before"),
    clockAfter: real("clock_after"),
    timeSpent: real("time_spent"),
    phase: text("phase").notNull(), // opening | middlegame | endgame
    severity: text("severity").notNull(), // losing | advantage_lost | still_winning
    tags: jsonb("tags").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    uniqueIndex("blunders_user_game_ply").on(t.userId, t.gameId, t.ply),
    // The train-queue focus decks filter with jsonb `?|` — needs a GIN index.
    index("blunders_tags_gin").using("gin", t.tags),
    check("blunders_phase_check", sql`${t.phase} in ('opening', 'middlegame', 'endgame')`),
    check(
      "blunders_severity_check",
      sql`${t.severity} in ('losing', 'advantage_lost', 'still_winning')`,
    ),
  ],
);

export const srs = pgTable(
  "srs",
  {
    blunderId: uuid("blunder_id")
      .primaryKey()
      .references(() => blunders.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    dueOn: date("due_on"),
    retired: boolean("retired").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("srs_user").on(t.userId)],
);

// One row per puzzle attempt — the raw material for progress tracking.
export const trainingLog = pgTable(
  "training_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    blunderId: uuid("blunder_id")
      .notNull()
      .references(() => blunders.id, { onDelete: "cascade" }),
    correct: boolean("correct").notNull(),
    // How the answer came about: correct | also_good | repeated | wrong | revealed
    // (null on rows from before this column existed).
    kind: text("kind"),
    // First sight of the puzzle vs a scheduled review.
    isReview: boolean("is_review").notNull().default(false),
    // Client-generated idempotency key: a retried submission whose first
    // attempt actually committed must not advance the schedule twice.
    attemptId: text("attempt_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [
    index("training_log_user").on(t.userId),
    uniqueIndex("training_log_attempt").on(t.attemptId),
  ],
);

// Mastery state for the fundamentals curriculum (positions live in code).
export const fundamentals = pgTable(
  "fundamentals",
  {
    userId: text("user_id").notNull(),
    positionId: text("position_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    // Re-verification schedule: mastery decays, so a mastered position comes
    // back on the fundamentals ladder until it is secured.
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    dueOn: date("due_on"),
    secured: boolean("secured").notNull().default(false),
    // Idempotency for re-verification submissions.
    lastAttemptId: text("last_attempt_id"),
    // Any attempt, passed or failed — completedAt alone misses the days a
    // player worked at a position and did not convert it.
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.positionId] })],
);

// Opening repertoire progress: one row per user x line (lines live in code).
// Recalling a move order decays the way a puzzle answer does, so lines ride
// the deck's ladder rather than the longer fundamentals one.
export const openingLines = pgTable(
  "opening_lines",
  {
    userId: text("user_id").notNull(),
    lineId: text("line_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    // First clean run from memory; before it, attempts are just learning.
    learnedAt: timestamp("learned_at", { withTimezone: true }),
    reps: integer("reps").notNull().default(0),
    lapses: integer("lapses").notNull().default(0),
    dueOn: date("due_on"),
    retired: boolean("retired").notNull().default(false),
    lastAttemptId: text("last_attempt_id"),
    lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.lineId] })],
);

// Woodpecker drill progress: one row per user x category. The same set is
// cycled; each finished cycle's stats append to `cycles`.
export const drills = pgTable(
  "drills",
  {
    userId: text("user_id").notNull(),
    category: text("category").notNull(),
    band: integer("band").notNull().default(1),
    cycle: integer("cycle").notNull().default(1),
    idx: integer("idx").notNull().default(0),
    curCorrect: integer("cur_correct").notNull().default(0),
    curSeconds: real("cur_seconds").notNull().default(0),
    cycles: jsonb("cycles")
      .$type<{ correct: number; total: number; seconds: number }[]>()
      .notNull()
      .default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.category] })],
);

// One row per drill attempt. The unique attempt id is what makes the drill
// write idempotent: a retry of *any* attempt — not just the most recent —
// conflicts here and leaves `drills` untouched.
export const drillAttempts = pgTable(
  "drill_attempts",
  {
    attemptId: text("attempt_id").primaryKey(),
    userId: text("user_id").notNull(),
    category: text("category").notNull(),
    correct: boolean("correct").notNull(),
    seconds: real("seconds").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("drill_attempts_user_category").on(t.userId, t.category)],
);

export const plans = pgTable("plans", {
  userId: text("user_id").primaryKey(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).defaultNow(),
  content: jsonb("content").notNull(),
});

// Explicit user choices that inference must not override. `primaryTimeClass`
// is the format the player is training for: the plan, its targets, and the
// progress trend are all measured in it.
export const userPrefs = pgTable("user_prefs", {
  userId: text("user_id").primaryKey(),
  primaryTimeClass: text("primary_time_class"),
  // The player's IANA zone, learned from the browser. Every route that
  // schedules by calendar day reads it so they agree on when "tomorrow" is.
  timezone: text("timezone"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});

// Client-side failures. Vercel captures server errors; a Stockfish worker
// that fails to start, a save that never lands, or an unhandled rejection in
// the browser is invisible without this — which is how a 90-minute silent
// analysis outage went unnoticed.
export const clientErrors = pgTable(
  "client_errors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(), // engine | analysis | save | unhandled | fetch
    message: text("message").notNull(),
    context: jsonb("context").$type<Record<string, unknown>>(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (t) => [index("client_errors_user_created").on(t.userId, t.createdAt)],
);

// Per-user request budgets, chiefly for the routes that call chess.com and
// lichess from the server's IP — one runaway client must not get the whole
// app throttled by a platform.
export const rateLimits = pgTable(
  "rate_limits",
  {
    userId: text("user_id").notNull(),
    bucket: text("bucket").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.bucket] })],
);
