"use client";

// Board themes and piece set for the trainer.
// "brown" mirrors lichess's classic board, "green" the chess.com tournament
// look, "walnut" is the house style. Piece set: cburnett (lichess's default),
// (c) Colin M.L. Burnett, GPLv2+ (also CC BY-SA 3.0) — see README and /credits.

import type React from "react";
import { useSyncExternalStore } from "react";

export type BoardThemeId = "brown" | "green" | "walnut";

export type BoardTheme = {
  label: string;
  light: string;
  dark: string;
  lightCoord: string;
  darkCoord: string;
};

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  brown: {
    label: "Brown",
    light: "#F0D9B5",
    dark: "#B58863",
    lightCoord: "#B58863",
    darkCoord: "#F0D9B5",
  },
  green: {
    label: "Green",
    light: "#EEEED2",
    dark: "#769656",
    lightCoord: "#769656",
    darkCoord: "#EEEED2",
  },
  walnut: {
    label: "Walnut",
    light: "#EAD9B5",
    dark: "#9E7043",
    lightCoord: "#9E7043",
    darkCoord: "#EAD9B5",
  },
};

// Interaction highlights, lichess-style. Same across board themes.
export const HL = {
  selected: { backgroundColor: "rgba(20, 85, 30, 0.5)" },
  lastMove: { backgroundColor: "rgba(155, 199, 0, 0.41)" },
  moveDot: {
    background: "radial-gradient(rgba(20, 85, 30, 0.5) 22%, transparent 25%)",
  },
  captureRing: {
    background:
      "radial-gradient(transparent 0%, transparent 79%, rgba(20, 85, 30, 0.35) 80%)",
  },
  check: {
    background:
      "radial-gradient(ellipse at center, rgba(255, 0, 0, 0.55) 0%, rgba(231, 0, 0, 0.35) 25%, transparent 89%)",
  },
  best: { backgroundColor: "rgba(98, 153, 36, 0.55)" },
  played: { backgroundColor: "rgba(200, 52, 41, 0.5)" },
} satisfies Record<string, React.CSSProperties>;

const PIECE_CODES = [
  "wK", "wQ", "wR", "wB", "wN", "wP",
  "bK", "bQ", "bR", "bB", "bN", "bP",
] as const;

function pieceImg(code: string) {
  const Render = () => (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/pieces/cburnett/${code}.svg`}
      alt={code}
      draggable={false}
      style={{ width: "100%", height: "100%", display: "block" }}
    />
  );
  Render.displayName = `Piece${code}`;
  return Render;
}

export const cburnettPieces = Object.fromEntries(
  PIECE_CODES.map((code) => [code, pieceImg(code)]),
);

export function loadBoardTheme(): BoardThemeId {
  try {
    const v = localStorage.getItem("bc:boardTheme");
    if (v === "brown" || v === "green" || v === "walnut") return v;
  } catch {}
  return "brown";
}

const themeListeners = new Set<() => void>();

export function saveBoardTheme(id: BoardThemeId) {
  try {
    localStorage.setItem("bc:boardTheme", id);
  } catch {}
  themeListeners.forEach((l) => l());
}

function subscribeTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  return () => themeListeners.delete(listener);
}

/**
 * The persisted board theme as an external store: SSR renders the default and
 * the client snapshot takes over on hydration — no setState-in-effect dance.
 */
export function useBoardTheme(): BoardThemeId {
  return useSyncExternalStore(subscribeTheme, loadBoardTheme, () => "brown");
}
