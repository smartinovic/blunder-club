// Woodpecker drill sets: curated lichess puzzles (CC0 database) grouped by
// the weakness categories our analyzer diagnoses. The same fixed set is
// cycled until it's fast and clean — pattern volume where the player's
// history says it's needed.

import puzzleData from "./drill-puzzles.json";
import type { ProfileAggregates } from "./plan";

export type DrillPuzzle = { id: string; fen: string; moves: string; rating: number };

export type DrillCategory = {
  key: string;
  label: string;
  description: string;
};

export const DRILL_CATEGORIES: DrillCategory[] = [
  {
    key: "giveaways",
    label: "Hanging pieces",
    description: "Spot the piece that's free to take — and stop leaving yours en prise.",
  },
  {
    key: "forks",
    label: "Forks",
    description: "One piece, two targets. The most common tactic at every level.",
  },
  {
    key: "pins_skewers",
    label: "Pins & skewers",
    description: "Pieces that can't move, and pieces that must — line tactics.",
  },
  {
    key: "discovered",
    label: "Discovered attacks",
    description: "Move one piece, unleash another. The tactic people never see coming.",
  },
  {
    key: "mates",
    label: "Mate in 1–2",
    description: "Finish the game when the chance appears — and see it coming against you.",
  },
  {
    key: "back_rank",
    label: "Back-rank mates",
    description: "The airless first rank — the pattern behind countless sudden wins and losses.",
  },
  {
    key: "endgame",
    label: "Endgame tactics",
    description: "Simplified positions, concrete wins. Autopilot dies here.",
  },
  {
    key: "deflection",
    label: "Deflection & decoy",
    description: "Drag a defender off its job, or lure a piece onto the wrong square.",
  },
  {
    key: "xray",
    label: "X-ray & interference",
    description: "Attack through a piece, or cut a defender's line in half.",
  },
  {
    key: "zwischenzug",
    label: "In-between moves",
    description: "The move before the recapture. Missing these is why 'forced' lines aren't.",
  },
  {
    key: "defending",
    label: "Defending",
    description: "Their attack, your move: the resource that holds instead of the one that loses.",
  },
];

// Difficulty band = index into each category's puzzle sets (4 sets per
// category, curated by puzzle rating). Deliberately different granularity
// from the plan's narrative rating bands in plan.ts and the per-position
// rating ranges in fundamentals.ts — each serves its own feature.
export function bandForRating(rating: number | null): number {
  const r = rating ?? 1000;
  if (r < 900) return 0;
  if (r < 1300) return 1;
  if (r < 1700) return 2;
  return 3;
}

export function drillSet(category: string, band: number): DrillPuzzle[] {
  const cat = (puzzleData as Record<string, DrillPuzzle[][]>)[category];
  return cat?.[Math.min(band, cat.length - 1)] ?? [];
}

export type DrillRecommendation = {
  key: string;
  recommended: boolean;
  evidence: string | null;
  score: number;
};

/** Rank drill categories by what the player's blunder history shows. */
export function recommendDrills(agg: ProfileAggregates): DrillRecommendation[] {
  const n = agg.blunderCount || 1;
  const t = (k: string) => agg.tagCounts[k] ?? 0;
  const pct = (x: number) => Math.round((100 * x) / n);

  const giveawayPct = pct(t("hung_piece") + t("missed_opponent_threat"));
  const tacticPct = pct(t("missed_tactic"));
  const matePct = pct(t("missed_mate") + t("allowed_mate"));
  const endgamePct = pct(agg.phaseCounts["endgame"] ?? 0);
  const unclassifiedPct = pct(t("unclassified"));
  const threatPct = pct(t("missed_opponent_threat") + t("allowed_mate"));

  const evidence: Record<string, { score: number; text: string | null }> = {
    giveaways: {
      score: giveawayPct,
      text: giveawayPct >= 20 ? `${giveawayPct}% of your blunders were a hung piece or missed threat` : null,
    },
    forks: {
      score: tacticPct,
      text: tacticPct >= 10 ? `${tacticPct}% of your blunders were missed tactics` : null,
    },
    pins_skewers: {
      score: tacticPct * 0.95,
      text: tacticPct >= 10 ? `${tacticPct}% of your blunders were missed tactics` : null,
    },
    discovered: {
      score: tacticPct * 0.9,
      text: tacticPct >= 10 ? `${tacticPct}% of your blunders were missed tactics` : null,
    },
    mates: {
      score: matePct * 1.5,
      text: matePct >= 6 ? `${matePct}% of your blunders involved a missed or allowed mate` : null,
    },
    back_rank: {
      score: matePct * 1.2,
      text: matePct >= 6 ? `${matePct}% of your blunders involved a missed or allowed mate` : null,
    },
    endgame: {
      score: endgamePct * 0.8,
      text: endgamePct >= 30 ? `${endgamePct}% of your blunders come in the endgame` : null,
    },
    // Motifs the tagger cannot name. When a big share of blunders comes back
    // "unclassified", these are the patterns most likely hiding in it.
    deflection: {
      score: tacticPct * 0.85 + unclassifiedPct * 0.5,
      text:
        unclassifiedPct >= 15
          ? `${unclassifiedPct}% of your blunders don't match a named pattern — deflection is a common one`
          : tacticPct >= 10
            ? `${tacticPct}% of your blunders were missed tactics`
            : null,
    },
    xray: {
      score: tacticPct * 0.8 + unclassifiedPct * 0.4,
      text: unclassifiedPct >= 15 ? `${unclassifiedPct}% of your blunders are unclassified` : null,
    },
    zwischenzug: {
      score: tacticPct * 0.75 + unclassifiedPct * 0.4,
      text: unclassifiedPct >= 15 ? `${unclassifiedPct}% of your blunders are unclassified` : null,
    },
    defending: {
      score: threatPct * 1.3,
      text:
        threatPct >= 15
          ? `${threatPct}% of your blunders were a missed threat or an allowed mate`
          : null,
    },
  };

  return DRILL_CATEGORIES.map((c) => {
    const e = evidence[c.key] ?? { score: 0, text: null };
    return { key: c.key, recommended: e.text !== null, evidence: e.text, score: e.score };
  }).sort((a, b) => Number(b.recommended) - Number(a.recommended) || b.score - a.score);
}
