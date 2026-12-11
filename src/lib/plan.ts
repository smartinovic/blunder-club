// Training-plan generator: rating band x mistake profile -> concrete weekly plan.
//
// The plan is built from a recent window of the player's primary time control
// (see aggregates.ts) — not from all history mixed across formats — and it
// refuses to over-diagnose when the sample is too small.

export type OpeningCluster = {
  opening: string;
  count: number; // blunders in this opening
  games: number; // games played in this opening (analyzed, primary class)
  perGame: number; // blunders per game in this opening
};

export type WindowAggregates = {
  timeClass: string | null; // the primary time control the window covers
  games: number;
  blunders: number;
  blundersPerGame: number;
  tagCounts: Record<string, number>;
  phaseCounts: Record<string, number>;
  medianTimeSpent: number | null;
};

export type ProfileAggregates = {
  rating: number | null;
  ratingSource: string | null; // e.g. "chess.com rapid"
  gamesAnalyzed: number;
  blunderCount: number;
  blundersPerGame: number;
  tagCounts: Record<string, number>;
  phaseCounts: Record<string, number>;
  severityCounts: Record<string, number>;
  openingClusters: OpeningCluster[]; // rate-ranked, minimum sample enforced
  medianTimeSpent: number | null; // seconds spent on blunder moves
  byTimeClass: Record<string, { games: number; blunders: number }>;
  primaryTimeClass: string | null;
  timeClassPinned: boolean; // true when the player chose it, not inference
  recent: WindowAggregates; // the plan's evidence window
  lowData: boolean;
};

export type FocusArea = {
  key: string;
  title: string;
  evidence: string;
  drills: string[];
};

export type MethodPrinciple = {
  principle: string;
  detail: string;
  source: string;
  url: string;
};

export type PlanTarget = {
  key: "blunders_per_game" | "snap_share" | "giveaway_share" | "cadence";
  metric: string;
  current: string;
  goal: string;
};

export type PlanContent = {
  ratingBand: { label: string; note: string };
  headline: string;
  // What the plan was computed from — progress checks measure against this,
  // never against the data that generated the plan.
  basis?: { timeClass: string | null; windowGames: number; windowBlunders: number; lowData: boolean };
  baseline?: { blundersPerGame: number; snapPct: number; giveawayPct: number };
  focusAreas: FocusArea[];
  habitRule: { title: string; rule: string; why: string };
  weeklySchedule: { day: string; title: string; minutes: number; items: string[] }[];
  targets: PlanTarget[];
  method: MethodPrinciple[];
};

// The research behind the plan structure. Shown on the plan page and /method.
export const METHOD_PRINCIPLES: MethodPrinciple[] = [
  {
    principle: "Serious study beats volume of play",
    detail:
      "Accumulated deliberate study is the strongest single predictor of chess rating — stronger than tournament play. That's why this plan protects short, focused sessions over 'just play more'.",
    source: "Charness et al., The role of deliberate practice in chess expertise (2005)",
    url: "https://onlinelibrary.wiley.com/doi/10.1002/acp.1106",
  },
  {
    principle: "Repetition makes patterns automatic",
    detail:
      "Solve the same set of positions again and again, each cycle faster than the last, until the patterns are instant. The Drills page runs it that way; your blunder deck adds spaced repetition on the patterns you actually miss.",
    source: "Smith & Tikkanen, The Woodpecker Method (2018)",
    url: "https://www.chess.com/blog/Chessable/the-woodpecker-method-explained-turbocharge-your-tactical-and-strategic-vision",
  },
  {
    principle: "Your own games are the syllabus",
    detail:
      "Heisman's improvement loop: review your games, find where your thinking failed, and use the engine only to catch the tactical mistakes. Blunder Club automates the engine pass and tags the pattern behind each mistake.",
    source: "Dan Heisman, Novice Nook / The Improving Chess Thinker",
    url: "https://www.danheisman.com/thought-process-and-general-improvement.html",
  },
  {
    principle: "Real Chess, not Hope Chess",
    detail:
      "Before every move, make sure you can meet every check, capture, and threat your opponent has in reply. Moving without that check is what Heisman calls 'Hope Chess'. The habit rule in this plan exists to force the switch.",
    source: "Dan Heisman, Thought Process Principles",
    url: "https://www.danheisman.com/thought-process-principles.html",
  },
  {
    principle: "Play long enough to think",
    detail:
      "Rapid at 15|10 or slower converts study into strength: you have time to calculate, plan, and practice endgames. Keep blitz as a small side dish for openings and fun, not as the main diet.",
    source: "Nate Solon, Which Time Control Is Best For Improvement?; ChessGoals data",
    url: "https://www.zwischenzug.gg/p/which-time-control-is-best-for-improvement",
  },
];

const BANDS: { max: number; label: string; note: string }[] = [
  {
    max: 800,
    label: "Foundations (under 800)",
    note: "At this level games are decided almost entirely by free pieces. Nothing else on this plan matters until every move gets a one-second safety check.",
  },
  {
    max: 1100,
    label: "Board safety (800–1100)",
    note: "Most games here are decided by hanging pieces and missed one-move threats, not by openings or strategy. The fastest rating gains come from eliminating giveaways, not from learning new ideas.",
  },
  {
    max: 1400,
    label: "Tactics first (1100–1400)",
    note: "Blunder rate is falling but tactical vision decides games: forks, pins, and two-move combinations, for you and against you. Pattern volume plus a consistent pre-move check is the whole recipe.",
  },
  {
    max: 1700,
    label: "Calculation & structure (1400–1700)",
    note: "Games are decided by calculation depth and accumulating small advantages. Candidate-move discipline and core rook endgames pay the most here.",
  },
  {
    max: 2000,
    label: "Positional depth (1700–2000)",
    note: "Tactics are table stakes; plans, pawn structures, and converting better positions decide results. Study whole games in your openings, not just lines.",
  },
  {
    max: Infinity,
    label: "Refinement (2000+)",
    note: "Improvement is targeted maintenance: sharpen calculation daily, patch specific opening and endgame gaps, and treat every loss as data.",
  },
];

function pct(n: number, d: number): number {
  return d ? Math.round((100 * n) / d) : 0;
}

export function generatePlan(p: ProfileAggregates): PlanContent {
  const rating = p.rating ?? 1000;
  const band = BANDS.find((b) => rating < b.max)!;

  // All evidence below comes from the recent window in the primary time
  // control — recency and format both matter for "what to work on next".
  const w = p.recent;
  const classLabel = w.timeClass ?? "recent";
  const n = w.blunders || 1;

  const t = (k: string) => w.tagCounts[k] ?? 0;
  const hungRate = pct(t("hung_piece") + t("missed_opponent_threat"), n);
  const snapRate = pct(t("snap_move"), n);
  const clockRate = pct(t("time_pressure"), n);
  const tacticRate = pct(t("missed_tactic") + t("missed_mate"), n);
  const endgameRate = pct(w.phaseCounts["endgame"] ?? 0, n);
  const openingRate = pct(w.phaseCounts["opening"] ?? 0, n);
  const topOpening = p.openingClusters[0];

  /* ----- score focus-area candidates, keep top 3 ----- */
  const candidates: { score: number; area: FocusArea }[] = [
    {
      score: hungRate * (rating < 1400 ? 1.4 : 1.0),
      area: {
        key: "board_safety",
        title: "Stop the giveaways",
        evidence: `${hungRate}% of your last ${w.games} ${classLabel} games' blunders were a hung piece or a missed one-move threat.`,
        drills: [
          "Before every move, run the scan: what are ALL the checks, captures, and threats my opponent has after this move?",
          "Your blunder deck is built for exactly this — every rep is a position where the scan would have saved you.",
          "After each opponent move ask one question first: what changed? What does that piece now attack?",
        ],
      },
    },
    {
      score: (snapRate + clockRate) * 1.1,
      area: {
        key: "time_discipline",
        title: "Use your clock",
        evidence: `${snapRate}% of your recent blunders were played in seconds${clockRate ? `, and ${clockRate}% came in time pressure` : ""} — these are process failures, not knowledge gaps.`,
        drills: [
          "Adopt a hard floor: no move in under 8 seconds while you have more than 2 minutes, no exceptions — recaptures included.",
          "Sit on your hands (literally) after deciding a move; re-check the target square once before playing it.",
          "If you notice you're premoving or replying instantly, stand up from the game for 10 seconds.",
        ],
      },
    },
    {
      score: tacticRate * (rating < 1700 ? 1.2 : 1.0),
      area: {
        key: "tactics",
        title: "Cash in your tactics",
        evidence: `${tacticRate}% of your recent blunders were a missed tactic or missed mate — chances you created and didn't take.`,
        drills: [
          "15 puzzles a day at a level you solve ~80% of — volume builds pattern memory faster than hard puzzles do.",
          "When a puzzle mentions a motif (fork, pin, deflection), name it out loud before moving.",
          "In games, when you see a forcing move, calculate it FIRST even if it looks unsound.",
        ],
      },
    },
    {
      score: endgameRate * 0.9,
      area: {
        key: "endgame",
        title: "Endgame technique",
        evidence: `${endgameRate}% of your recent blunders come in the endgame — simplified positions you should be converting or holding.`,
        drills: [
          "Master the non-negotiables in order: K+P opposition, the square rule, Lucena, Philidor.",
          "Play out drawn/won K+P endings against the computer until you never misplay them.",
          "In your games, when the queens come off, slow down — endgames punish autopilot hardest.",
        ],
      },
    },
    {
      // Openings earn a slot when the phase share is high or one opening's
      // blunder RATE clearly exceeds the personal average (not raw counts).
      score:
        openingRate * 0.8 +
        (topOpening && topOpening.perGame > w.blundersPerGame * 1.25 ? 15 : 0),
      area: {
        key: "openings",
        title: topOpening ? `Fix your ${topOpening.opening} games` : "Opening consistency",
        evidence: topOpening
          ? `${topOpening.opening}: ${topOpening.count} blunders in ${topOpening.games} games (${topOpening.perGame}/game vs your ${w.blundersPerGame.toFixed(1)} average)${openingRate ? `; ${openingRate}% of recent blunders happen inside the first 10 moves` : ""}.`
          : `${openingRate}% of your recent blunders happen inside the first 10 moves.`,
        drills: [
          "Pick ONE reply to each of your opponents' main first moves and play it every game for a month.",
          topOpening
            ? `Review your five worst ${topOpening.opening} blunders from the deck and write one sentence on the pattern.`
            : "Review your opening blunders in the deck and write one sentence per pattern.",
          "Learn plans (where pieces belong, which pawn breaks) rather than memorizing move orders.",
        ],
      },
    },
  ];

  // The residual competes like any other candidate: in a test sample about 15%
  // of blunders were unclassified, a real pattern that stayed invisible whenever any hung
  // piece existed.
  const unclassifiedShare = pct(t("unclassified"), n);

  /* ----- residual: blunders the tagger cannot explain -----
     Every candidate above keys off a tag or phase. A window can legitimately
     score zero on all of them — bullet disables the clock tags, and a game
     can be lost to plain miscalculation the heuristics do not name. Say so
     honestly instead of inventing a diagnosis (or crashing on an empty list). */
  const unclassifiedRate = unclassifiedShare;
  const residualArea: FocusArea = {
    key: "calculation",
    title: "Calculate before you commit",
    evidence:
      unclassifiedRate > 0
        ? `${unclassifiedRate}% of your recent blunders don't match a pattern we can name — they're calculation slips, not a knowledge gap with a label.`
        : "Your recent blunders don't cluster into one nameable pattern — they look like ordinary calculation slips.",
    drills: [
      "On every move, list your opponent's checks, captures and threats before deciding — most unnamed blunders are a reply you never looked at.",
      "Play out the forcing line in your head to a quiet position before committing; if you can't, pick the safer move.",
      "Work your blunder deck: these positions are the calculation you got wrong, replayed until the pattern is visible.",
    ],
  };

  /* ----- minimum-data gate: don't fake a confident diagnosis ----- */
  const dataFocus: FocusArea = {
    key: "build_dataset",
    title: "Build your dataset",
    evidence: `Only ${w.games} analyzed ${classLabel} game${w.games === 1 ? "" : "s"} (${w.blunders} blunder${w.blunders === 1 ? "" : "s"}) so far — too few to call anything a pattern yet.`,
    drills: [
      "Play rapid games (15|10 if available) and sync here after each session.",
      "Analyze everything you import — the profile sharpens with every game.",
      "Come back for a real diagnosis once ~10 games are analyzed.",
    ],
  };

  // Always at least one area: the residual covers a window that scores zero
  // everywhere, so focusAreas is never empty and the headline can index it.
  const ranked = [...candidates, { score: unclassifiedShare, area: residualArea }]
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
  const scored = ranked.length > 0 ? ranked.map((c) => c.area) : [residualArea];
  const focusAreas = p.lowData ? [dataFocus, ...scored.slice(0, 1)] : scored.slice(0, 3);

  /* ----- habit rule: the single behavioral change with most leverage ----- */
  const habitRule =
    snapRate >= 25
      ? {
          title: "The 8-second floor",
          rule: "No move in under 8 seconds while you have over 2 minutes on the clock.",
          why: `${snapRate}% of your recent blunders were snap moves. This one rule attacks your biggest leak directly.`,
        }
      : hungRate >= 35
        ? {
            title: "The safety scan",
            rule: "Before releasing any move: checks, captures, threats — theirs, then yours.",
            why: `${hungRate}% of your recent blunders were giveaways a 3-second scan would catch.`,
          }
        : {
            title: "Forcing moves first",
            rule: "On every move, examine forcing moves (checks and captures) before quiet ones.",
            why: "It converts your tactical chances and catches your opponent's at the same time.",
          };

  /* ----- weekly schedule ----- */
  const deck = "Blunder deck reps (your own mistakes, spaced repetition)";
  const f0 = focusAreas[0]?.title ?? "Focus work";
  const f1 = focusAreas[1]?.title ?? "Second focus";
  const weeklySchedule = [
    { day: "Mon", title: "Deck + tactics", minutes: 20, items: [deck + " — 10 min", "Puzzle set at ~80% solve rate — volume at the right level beats grinding hard ones — 10 min"] },
    { day: "Tue", title: f0, minutes: 20, items: [deck + " — 10 min", `${f0}: work one drill from the list — 10 min`] },
    { day: "Wed", title: "Slow game", minutes: 30, items: [`One rapid game — 15|10 if available, never faster than 10|0 — applying: ${habitRule.title}`, "Immediately note the first moment you felt lost"] },
    { day: "Thu", title: f1, minutes: 20, items: [deck + " — 10 min", `${f1}: work one drill from the list — 10 min`] },
    { day: "Fri", title: "Deck + tactics", minutes: 20, items: [deck + " — 10 min", "Puzzle set — 10 min"] },
    { day: "Sat", title: "Play + review", minutes: 40, items: ["Two rapid games with the habit rule (blitz only as dessert — keep it under ~15% of your playing time)", "Sync here afterwards and skim the new blunders — read the tags, don't self-flagellate"] },
    { day: "Sun", title: "Rest or casual", minutes: 0, items: ["Optional: watch one annotated game in your main opening"] },
  ];

  /* ----- measurable targets, with a frozen baseline -----
     Progress is judged only on games played AFTER this plan was generated
     (see progress.ts) — a target must never be met by the data it came from. */
  const targets: PlanTarget[] = p.lowData
    ? [
        {
          key: "cadence",
          metric: "Games analyzed",
          current: String(w.games),
          goal: `${Math.max(10, w.games + 10)} ${classLabel} games`,
        },
      ]
    : [
        {
          key: "blunders_per_game",
          metric: `Blunders per game (${classLabel})`,
          current: w.blundersPerGame.toFixed(1),
          goal: Math.max(0.5, w.blundersPerGame * 0.7).toFixed(1),
        },
        ...(snapRate >= 15
          ? [
              {
                key: "snap_share",
                metric: "Snap-move share of blunders",
                current: `${snapRate}%`,
                goal: `${Math.max(10, Math.round(snapRate / 2))}%`,
              } as PlanTarget,
            ]
          : []),
        ...(hungRate >= 20
          ? [
              {
                key: "giveaway_share",
                metric: "Giveaway share (hung piece + missed threat)",
                current: `${hungRate}%`,
                goal: `${Math.max(15, hungRate - 15)}%`,
              } as PlanTarget,
            ]
          : []),
        {
          key: "cadence",
          metric: "Review cadence",
          current: "—",
          goal: "Re-sync and re-generate this plan every ~20 games",
        },
      ];

  const headline = p.lowData
    ? `Early read: ${w.blunders} blunder${w.blunders === 1 ? "" : "s"} across ${w.games} analyzed ${classLabel} game${w.games === 1 ? "" : "s"} — a starting point, not a diagnosis. Analyze more games to sharpen it.`
    : `${w.blunders} blunders across your last ${w.games} analyzed ${classLabel} games ` +
      `(${w.blundersPerGame.toFixed(1)} per game). ` +
      `Your profile says: ${f0.toLowerCase()} first, ${focusAreas[1] ? focusAreas[1].title.toLowerCase() : "then keep going"}.`;

  return {
    ratingBand: { label: band.label, note: band.note },
    headline,
    basis: {
      timeClass: w.timeClass,
      windowGames: w.games,
      windowBlunders: w.blunders,
      lowData: p.lowData,
    },
    baseline: {
      blundersPerGame: Math.round(10 * w.blundersPerGame) / 10,
      snapPct: snapRate,
      giveawayPct: hungRate,
    },
    focusAreas,
    habitRule,
    weeklySchedule,
    targets,
    method: METHOD_PRINCIPLES,
  };
}
