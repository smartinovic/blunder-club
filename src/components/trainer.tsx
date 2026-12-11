"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import { Engine } from "@/lib/analysis/engine";
import { reportError } from "@/lib/report-error";
import {
  CLAMP_CP,
  SEVERITY_LABELS,
  TAG_LABELS,
  type TrainQueueItem,
  type TrainVerdictKind,
} from "@/lib/types";
import { BOARD_THEMES, HL, cburnettPieces, useBoardTheme } from "@/lib/board-theme";

function fmtEval(cp: number, mate: number | null): string {
  if (mate !== null && mate !== 0) return (mate > 0 ? "+M" : "−M") + Math.abs(mate);
  const v = cp / 100;
  return (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(1);
}

/**
 * What the move cost, phrased so it agrees with the two evals shown beside it.
 *
 * The stored numbers are centipawns (-19 -> -315, a 296cp loss). Rounding each
 * to one decimal independently gives "-0.2 -> -3.1" next to "losing 3.0", and
 * the arithmetic on screen visibly fails to close. Derive the loss from the
 * same rounded values the reader can see.
 */
function lossPhrase(item: TrainQueueItem): string {
  const hadMate = item.mateBefore !== null && item.mateBefore !== 0;
  const allowedMate = item.mateAfter !== null && item.mateAfter !== 0;
  if (hadMate && allowedMate) return "turning your forced mate into theirs";
  if (hadMate) return "giving up a forced mate";
  if (allowedMate) return "walking into a forced mate";
  const shownBefore = Number((item.evalBefore / 100).toFixed(1));
  const shownAfter = Number((item.evalAfter / 100).toFixed(1));
  return `losing ${(shownBefore - shownAfter).toFixed(1)} pawns of eval`;
}

function fmtClock(sec: number | null): string {
  if (sec === null) return "?";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

// "unchecked" is client-only: the engine equivalence check itself failed, so
// the move is unjudgeable — shown as such, never recorded as a lapse.
type VerdictKind = TrainVerdictKind | "unchecked";
type Verdict = { kind: VerdictKind } | null;

// An alternative move is accepted when its evaluation stays within this many
// centipawns of the position's value before the blunder.
const EQUIVALENT_TOLERANCE_CP = 60;
// Node budget for the equivalence check — fast, and plenty at blitz depth.
const CHECK_NODES = 40_000;

const FOCUS_DECKS = [
  { id: "all", label: "Everything" },
  { id: "giveaways", label: "Giveaways" },
  { id: "tactics", label: "Missed tactics" },
  { id: "winning", label: "Won positions" },
  { id: "endgame", label: "Endgame" },
  { id: "opening", label: "Opening" },
] as const;

type FocusId = (typeof FOCUS_DECKS)[number]["id"];

type QueueState = { queue: TrainQueueItem[] | null; error: boolean };

/**
 * A training session survives a reload.
 *
 * Answers are already saved server-side as they happen, but the *place* in the
 * set lived only in component state: reloading at 17/30 refetched a fresh
 * batch and started again at 1/30, which reads as losing the session.
 * Position and set are kept here so a reload resumes where it left off.
 */
type SavedSession = { focus: FocusId; idx: number; queue: TrainQueueItem[]; savedAt: number };
const SESSION_KEY = "bc:train:session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // a session is a sitting, not a week

function readSession(): SavedSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as SavedSession;
    if (!Array.isArray(s.queue) || typeof s.idx !== "number") return null;
    if (Date.now() - s.savedAt > SESSION_TTL_MS) return null;
    // A finished set has nothing to resume.
    if (s.idx >= s.queue.length) return null;
    return s;
  } catch {
    return null;
  }
}

function writeSession(s: SavedSession | null) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {}
}

export default function Trainer() {
  const [{ queue, error: queueError }, setQueueState] = useState<QueueState>({
    queue: null,
    error: false,
  });
  const [idx, setIdx] = useState(0);
  const [verdict, setVerdict] = useState<Verdict>(null);
  const [checking, setChecking] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [right, setRight] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [focus, setFocus] = useState<FocusId>("all");
  const [reloadTick, setReloadTick] = useState(0);
  const [displayFen, setDisplayFen] = useState<string | null>(null);
  // Walkthrough of the engine's line: null = not open, otherwise the ply shown.
  const [lineStep, setLineStep] = useState<number | null>(null);
  const themeId = useBoardTheme();
  const engineRef = useRef<Engine | null>(null);
  // Guards the async engine check against a stale continuation after Next.
  const submitEpochRef = useRef(0);
  // Set synchronously so a click and a drop from one gesture can't both
  // submit before React re-renders with the verdict.
  const lockedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const saved = readSession();
    if (saved && saved.focus === focus) {
      // Resume the same set at the same position; the answers already landed.
      // Deferred so the restore is not a synchronous setState in the effect.
      void Promise.resolve().then(() => {
        if (cancelled) return;
        setQueueState({ queue: saved.queue, error: false });
        setIdx(saved.idx);
      });
      return () => {
        cancelled = true;
      };
    }
    const param = focus === "all" ? "" : `?focus=${focus}`;
    fetch(`/api/train/queue${param}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (!cancelled) setQueueState({ queue: d.queue ?? [], error: false });
      })
      .catch(() => {
        if (!cancelled) setQueueState({ queue: [], error: true });
      });
    return () => {
      cancelled = true;
    };
  }, [focus, reloadTick]);

  useEffect(() => () => engineRef.current?.terminate(), []);

  // Persist after every advance so a reload lands on the same card.
  useEffect(() => {
    if (!queue || queue.length === 0) return;
    if (idx >= queue.length) {
      writeSession(null); // set finished — next visit starts fresh
      return;
    }
    writeSession({ focus, idx, queue, savedAt: Date.now() });
  }, [focus, idx, queue]);

  const item = queue?.[idx] ?? null;
  const userColorChar = item?.color === "white" ? "w" : "b";
  const theme = BOARD_THEMES[themeId];

  const legalBoard = useMemo(() => (item ? new Chess(item.fen) : null), [item]);

  /**
   * The engine's continuation, replayed on the board.
   *
   * The line was already stored with the blunder and printed as text
   * ("Engine: O-O-O Ne3"), which is unreadable unless you can already see it.
   * Same walkthrough the fundamentals use: step it at your own pace.
   */
  const line = useMemo(() => {
    if (!item?.pv?.length) return { fens: [], sans: [], moves: [] as string[], labels: [] as string[] };
    const walk = new Chess(item.fen);
    const fens = [item.fen];
    const sans: string[] = [];
    const moves: string[] = [];
    const labels: string[] = [];
    for (const san of item.pv) {
      const num = walk.moveNumber();
      const turn = walk.turn();
      let mv;
      try {
        mv = walk.move(san);
      } catch {
        break;
      }
      fens.push(walk.fen());
      sans.push(mv.san);
      moves.push(mv.from + mv.to);
      labels.push(turn === "w" ? `${num}.` : labels.length === 0 ? `${num}...` : "");
    }
    return { fens, sans, moves, labels };
  }, [item]);
  const viewingLine = lineStep !== null;

  const stepLine = useCallback(
    (i: number) => setLineStep(Math.max(0, Math.min(line.fens.length - 1, i))),
    [line.fens.length],
  );

  const resetDeckView = useCallback((nextFocus: FocusId) => {
    setQueueState({ queue: null, error: false });
    setIdx(0);
    setVerdict(null);
    setChecking(false);
    setSaveFailed(false);
    setSelected(null);
    setDisplayFen(null);
    setLineStep(null);
    submitEpochRef.current++;
    lockedRef.current = false;
    writeSession(null);
    setFocus(nextFocus);
    setReloadTick((t) => t + 1);
  }, []);

  const persistResult = useCallback(async (puzzle: TrainQueueItem, kind: TrainVerdictKind) => {
    const attemptId = crypto.randomUUID();
    const correct = kind === "correct" || kind === "also_good";
    // Same attemptId on the retry: if the first attempt committed but the
    // response was lost, the server replays it instead of double-counting.
    const body = JSON.stringify({ blunderId: puzzle.id, correct, kind, attemptId });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/train/result", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        if (res.ok) return;
      } catch {}
    }
    setSaveFailed(true);
    reportError("save", "training result did not save", { blunderId: puzzle.id, kind });
  }, []);

  const settleVerdict = useCallback(
    (puzzle: TrainQueueItem, kind: VerdictKind, appliedUci: string) => {
      try {
        const b = new Chess(puzzle.fen);
        b.move({
          from: appliedUci.slice(0, 2),
          to: appliedUci.slice(2, 4),
          promotion: appliedUci[4] ?? "q",
        });
        setDisplayFen(b.fen());
      } catch {}
      setChecking(false);
      setVerdict({ kind });
      setSelected(null);
      if (kind === "unchecked") return; // unjudgeable — not scored, not recorded
      if (kind === "correct" || kind === "also_good") setRight((n) => n + 1);
      else setWrong((n) => n + 1);
      void persistResult(puzzle, kind);
    },
    [persistResult],
  );

  /** Not the engine's move — but is it just as good? Ask the engine. */
  const checkEquivalent = useCallback(
    async (puzzle: TrainQueueItem, moveUci: string) => {
      const epoch = ++submitEpochRef.current;
      setChecking(true);
      setSelected(null);
      // If the check itself can't run, the move is unjudgeable — never turn an
      // infra failure into a recorded lapse.
      let kind: VerdictKind = "unchecked";
      try {
        const b = new Chess(puzzle.fen);
        b.move({
          from: moveUci.slice(0, 2),
          to: moveUci.slice(2, 4),
          promotion: moveUci[4] ?? "q",
        });
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            let engine = engineRef.current;
            if (!engine || engine.isDead) {
              engine = new Engine(CHECK_NODES);
              engineRef.current = engine;
            }
            const ev = await engine.analyse(b.fen());
            const sign = puzzle.color === "white" ? 1 : -1;
            const userPov = Math.max(-CLAMP_CP, Math.min(CLAMP_CP, sign * ev.cpWhite));
            const WINNING_CP = 500;
            kind =
              userPov >= puzzle.evalBefore - EQUIVALENT_TOLERANCE_CP ||
              (userPov >= WINNING_CP && puzzle.evalBefore >= WINNING_CP)
                ? "also_good"
                : "wrong";
            break;
          } catch {
            // retry once with a fresh engine; kind stays "unchecked" if both fail
          }
        }
      } catch {}
      if (submitEpochRef.current !== epoch) return; // user moved on
      settleVerdict(puzzle, kind, moveUci);
    },
    [settleVerdict],
  );

  const submit = useCallback(
    (moveUci: string | null) => {
      if (!item || verdict || checking || lockedRef.current) return;
      lockedRef.current = true;
      if (moveUci === null) {
        settleVerdict(item, "revealed", item.bestUci);
        return;
      }
      // Compare the full UCI including promotion piece; the board defaults to
      // queen promotions, so an underpromotion "best" goes to the engine check.
      const played = moveUci;
      const best = item.bestUci;
      const exact =
        played === best || (best.length === 5 && best[4] === "q" && played === best.slice(0, 4));
      if (exact) {
        settleVerdict(item, "correct", best);
        return;
      }
      if (played === item.playedUci || played === item.playedUci.slice(0, 4)) {
        settleVerdict(item, "repeated", played);
        return;
      }
      void checkEquivalent(item, played);
    },
    [item, verdict, checking, settleVerdict, checkEquivalent],
  );

  const next = useCallback(() => {
    submitEpochRef.current++;
    lockedRef.current = false;
    setVerdict(null);
    setChecking(false);
    setSaveFailed(false);
    setSelected(null);
    setDisplayFen(null);
    setLineStep(null);
    setIdx((i) => i + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (lineStep !== null) {
        if (e.key === "ArrowRight") return stepLine(lineStep + 1);
        if (e.key === "ArrowLeft") return stepLine(lineStep - 1);
        if (e.key === "Escape") return setLineStep(null);
      }
      if ((e.key === "n" || e.key === "Enter") && verdict) next();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [verdict, next, lineStep, stepLine]);

  const focusChips = (
    // One swipeable row on a phone: wrapping put six decks on two rows and cost
    // another 30px above the board. Scrolls inside itself, so the page doesn't.
    <div
      className="mb-3 flex gap-1.5 overflow-x-auto pb-0.5 md:mb-4 md:flex-wrap md:overflow-visible"
      role="group"
      aria-label="Focused deck"
    >
      {FOCUS_DECKS.map((f) => (
        <button
          key={f.id}
          className="chip shrink-0 cursor-pointer"
          aria-pressed={focus === f.id}
          style={
            focus === f.id
              ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
              : undefined
          }
          onClick={() => resetDeckView(f.id)}
        >
          {f.label}
        </button>
      ))}
    </div>
  );

  if (queue === null)
    return (
      <div>
        {focusChips}
        <p className="text-ink-2">Loading your deck…</p>
      </div>
    );

  if (queueError) {
    return (
      <div>
        {focusChips}
        <div className="card mx-auto max-w-md py-10 text-center">
          <h2 className="text-xl">Couldn&apos;t load your deck.</h2>
          <p className="mt-2 text-sm text-ink-2">Check your connection and try again.</p>
          <button className="btn btn-primary mt-4 text-sm" onClick={() => resetDeckView(focus)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div>
        {focusChips}
        <div className="card mx-auto max-w-md py-10 text-center">
          <h2 className="text-xl">{queue.length === 0 && idx === 0 ? "Nothing due in this deck today." : "Session done."}</h2>
          <p className="mt-2 text-sm text-ink-2">
            {idx > 0
              ? `${right} right · ${wrong} wrong — misses come back tomorrow.`
              : "Try another focus, sync and analyze more games, or come back tomorrow for due reviews."}
          </p>
        </div>
      </div>
    );
  }

  const boardLocked = !!verdict || checking;

  const tryMove = (from: string, to: string): boolean => {
    if (!legalBoard || boardLocked) return false;
    const mv = legalBoard
      .moves({ verbose: true })
      .find((m) => m.from === from && m.to === to);
    if (!mv) return false;
    // Promotions default to a queen (no picker); the equivalence check keeps
    // that honest when the best move is an underpromotion.
    submit(from + to + (mv.promotion ? "q" : ""));
    return true;
  };

  /* ---- square highlights, lichess-style ---- */
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (viewingLine) {
    const mv = line.moves[lineStep - 1];
    if (mv) {
      squareStyles[mv.slice(0, 2)] = HL.best;
      squareStyles[mv.slice(2, 4)] = HL.best;
    }
  } else if (!verdict) {
    if (item.oppLastUci) {
      squareStyles[item.oppLastUci.slice(0, 2)] = HL.lastMove;
      squareStyles[item.oppLastUci.slice(2, 4)] = HL.lastMove;
    }
    if (legalBoard?.inCheck()) {
      const kingSq = legalBoard.findPiece({ type: "k", color: legalBoard.turn() })[0];
      if (kingSq) squareStyles[kingSq] = { ...squareStyles[kingSq], ...HL.check };
    }
    if (selected && legalBoard) {
      squareStyles[selected] = { ...squareStyles[selected], ...HL.selected };
      for (const m of legalBoard.moves({ square: selected as Square, verbose: true })) {
        squareStyles[m.to] = { ...squareStyles[m.to], ...(m.captured ? HL.captureRing : HL.moveDot) };
      }
    }
  } else {
    const best = item.bestUci;
    squareStyles[best.slice(0, 2)] = HL.best;
    squareStyles[best.slice(2, 4)] = HL.best;
    if (verdict.kind === "repeated" || verdict.kind === "revealed") {
      const played = item.playedUci;
      squareStyles[played.slice(0, 2)] = HL.played;
      squareStyles[played.slice(2, 4)] = HL.played;
    }
  }

  const headline =
    verdict?.kind === "correct"
      ? "That's the move."
      : verdict?.kind === "also_good"
        ? "Also good — the engine approves."
        : verdict?.kind === "repeated"
          ? "That's the same move you played in the game."
          : verdict?.kind === "revealed"
            ? "Here's the answer."
            : verdict?.kind === "unchecked"
              ? "Couldn't check that move."
              : verdict
                ? "Not this time."
                : null;

  // The same judgement in one phone-width line, with the move you were looking
  // for, because on mobile this is the only part of the verdict you can see
  // without scrolling.
  const shortVerdict =
    verdict?.kind === "correct"
      ? "That's the move."
      : verdict?.kind === "also_good"
        ? "Also good."
        : verdict?.kind === "repeated"
          ? `Your game move — best was ${item.bestSan}.`
          : verdict?.kind === "revealed"
            ? `The answer: ${item.bestSan}.`
            : verdict?.kind === "unchecked"
              ? "Couldn't check that move."
              : verdict
                ? `Not this time — best was ${item.bestSan}.`
                : null;

  const verdictColor =
    verdict?.kind === "correct" || verdict?.kind === "also_good"
      ? "var(--good)"
      : verdict?.kind === "unchecked"
        ? "var(--ink-2)"
        : "var(--status-losing)";

  const notationBase: React.CSSProperties = {
    fontSize: "11px",
    fontWeight: 600,
    fontFamily: "var(--font-plex-sans), sans-serif",
  };

  /**
   * Labels the board before the move and carries the verdict after it.
   *
   * Above the board on a desktop, below it on a phone: after you move, your
   * eyes and your thumb are at the bottom edge, next to the buttons — and the
   * full verdict card is far down the page there. Because the same line holds
   * both states it costs no extra height and nothing shifts under your thumb
   * when the answer arrives.
   */
  const statusRow = (phone: boolean) => (
    <div
      className={`flex items-baseline gap-3 ${phone ? "mt-2 md:hidden" : "mb-2 hidden md:flex"}`}
    >
      <span
        className="min-w-0 text-base font-bold sm:text-lg"
        style={{
          fontFamily: "var(--font-literata), Georgia, serif",
          ...(phone && verdict ? { color: verdictColor } : {}),
        }}
      >
        {phone
          ? (shortVerdict ?? `${item.color === "white" ? "White" : "Black"} to move`)
          : `${item.color === "white" ? "White" : "Black"} to move — find the better move`}
      </span>
      <span className="mono ml-auto whitespace-nowrap text-sm text-ink-3">
        {idx + 1} / {queue.length}
      </span>
    </div>
  );

  return (
    <div>
      {focusChips}
      <div className="flex flex-col items-start gap-6 md:flex-row md:gap-7">
        <div className="w-full min-w-0 md:max-w-[520px] md:flex-1 lg:max-w-[620px] lg:flex-[3] xl:max-w-[720px] 2xl:max-w-[820px]">
          {statusRow(false)}
        <Chessboard
          options={{
            position: viewingLine ? (line.fens[lineStep] ?? item.fen) : (displayFen ?? item.fen),
            boardOrientation: item.color,
            pieces: cburnettPieces,
            squareStyles,
            allowDragging: !boardLocked && !viewingLine,
            canDragPiece: ({ piece }) =>
              !boardLocked && !viewingLine && piece.pieceType[0] === userColorChar,
            lightSquareStyle: { backgroundColor: theme.light },
            darkSquareStyle: { backgroundColor: theme.dark },
            lightSquareNotationStyle: { ...notationBase, color: theme.lightCoord },
            darkSquareNotationStyle: { ...notationBase, color: theme.darkCoord },
            dropSquareStyle: { boxShadow: "inset 0 0 0 3px rgba(255, 255, 255, 0.65)" },
            showNotation: true,
            animationDurationInMs: 200,
            // Taps stay clicks (tap-tap moves on touch); a real drag starts after 10px.
            dragActivationDistance: 10,
            // Extends the library's default board style — replacing it drops
            // display:grid/width:100% and breaks layout on small screens.
            boardStyle: {
              display: "grid",
              gridTemplateColumns: "repeat(8, 1fr)",
              overflow: "hidden",
              width: "100%",
              height: "100%",
              position: "relative",
              borderRadius: "3px",
              boxShadow: "var(--shadow)",
              touchAction: "none",
            },
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              targetSquare ? tryMove(sourceSquare, targetSquare) : false,
            onSquareClick: ({ piece, square }) => {
              if (boardLocked) return;
              if (selected === null) {
                if (piece && piece.pieceType[0] === userColorChar) setSelected(square);
              } else if (square === selected) {
                setSelected(null);
              } else if (piece && piece.pieceType[0] === userColorChar) {
                setSelected(square);
              } else {
                if (!tryMove(selected, square)) setSelected(null);
              }
            },
          }}
        />

        {statusRow(true)}

        {/* On a phone the verdict card pushes the panel's buttons off screen,
            so the two actions that matter live under the board as well. */}
        <div className="mt-2 flex gap-2 md:hidden">
          {viewingLine ? (
            <>
              <button className="btn text-sm" disabled={lineStep === 0} onClick={() => stepLine(lineStep - 1)}>
                ←
              </button>
              <button
                className="btn btn-primary flex-1 text-sm"
                disabled={lineStep >= line.fens.length - 1}
                onClick={() => stepLine(lineStep + 1)}
              >
                Next move → <span className="mono">{lineStep}/{line.sans.length}</span>
              </button>
              <button className="btn text-sm" onClick={() => setLineStep(null)}>
                Close
              </button>
            </>
          ) : (
            <>
              <button className="btn flex-1 text-sm" disabled={boardLocked} onClick={() => submit(null)}>
                Show answer
              </button>
              <button className="btn btn-primary flex-1 text-sm" disabled={!verdict} onClick={next}>
                Next
              </button>
              {verdict && line.sans.length > 0 && (
                <button className="btn text-sm" onClick={() => setLineStep(0)}>
                  Line
                </button>
              )}
            </>
          )}
        </div>

        {/* "How bad was it" is the next question after the verdict, and it was
            three screens down. It fits here. */}
        {verdict && !viewingLine && (
          <p className="mono mt-2 text-xs text-ink-2 md:hidden">
            {fmtEval(item.evalBefore, item.mateBefore)}{" "}
            <span className="text-ink-3">→ you played {item.playedSan} →</span>{" "}
            {fmtEval(item.evalAfter, item.mateAfter)}
          </p>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-col gap-4 md:flex-1 lg:flex-[2]">
        <div className="card text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-ink-2">Game</dt>
            <dd className="min-w-0 break-words font-medium">
              {item.playedAt ? new Date(item.playedAt).toLocaleDateString() : "?"} · vs {item.oppRating ?? "?"} (you:{" "}
              {item.myRating ?? "?"})
            </dd>
            <dt className="text-ink-2">Opening</dt>
            <dd className="min-w-0 break-words font-medium">{item.opening ?? "?"}</dd>
            <dt className="text-ink-2">Move</dt>
            <dd className="min-w-0 break-words font-medium">
              {item.moveNumber}
              {item.oppLastMove ? ` after ${item.oppLastMove}` : ""} · {item.phase}
            </dd>
            <dt className="text-ink-2">Your clock</dt>
            <dd className="mono font-medium">{fmtClock(item.clockBefore)}</dd>
          </dl>
        </div>

        {/* On a phone these come before the game facts: after a move you want
            the explanation, not the date and the opening name. */}
        {checking && (
          <div className="card order-first md:order-none">
            <p className="text-sm text-ink-2">Not the engine&apos;s first choice — checking whether your move holds up…</p>
          </div>
        )}

        {verdict && (
          <div className="card order-first md:order-none">
            <p
              className="text-lg font-bold"
              style={{ fontFamily: "var(--font-literata), Georgia, serif", color: verdictColor }}
            >
              {headline}
            </p>
            {verdict.kind === "also_good" && (
              <p className="mt-1 text-sm text-ink-2">
                The engine&apos;s line was <b className="mono">{item.bestSan}</b>, but your move keeps the
                evaluation.
              </p>
            )}
            {verdict.kind === "unchecked" && (
              <p className="mt-1 text-sm text-ink-2">
                The engine couldn&apos;t verify it, so this attempt wasn&apos;t scored and won&apos;t
                affect your review schedule.
              </p>
            )}
            <p className="mono mt-2 text-sm">
              {fmtEval(item.evalBefore, item.mateBefore)}{" "}
              <span className="text-ink-3">→ you played {item.playedSan} →</span>{" "}
              {fmtEval(item.evalAfter, item.mateAfter)}
            </p>
            <p className="mt-2 text-sm">
              In the game you played <b className="mono">{item.playedSan}</b>, {lossPhrase(item)}.
            </p>
            <p className="mt-1 text-sm">
              Engine: <b className="mono">{item.pv.join(" ")}</b>
              {line.sans.length > 0 && !viewingLine && (
                <button
                  className="ml-2 font-medium underline"
                  style={{ color: "var(--accent)" }}
                  onClick={() => setLineStep(0)}
                >
                  play it out
                </button>
              )}
            </p>
            {item.timeSpent !== null && (
              <p className="mt-1 text-sm text-ink-2">
                You had {fmtClock(item.clockBefore)} and spent {item.timeSpent}s on this move.
              </p>
            )}
            {saveFailed && (
              <p className="mt-2 text-sm" style={{ color: "var(--status-losing)" }}>
                Couldn&apos;t save this result — it won&apos;t count toward your review schedule.
              </p>
            )}
            <p className="mt-3 flex flex-wrap gap-1.5">
              <span
                className={`chip ${item.severity === "losing" ? "chip-losing" : item.severity === "advantage_lost" ? "chip-adv" : ""}`}
              >
                {SEVERITY_LABELS[item.severity] ?? item.severity}
              </span>
              {item.tags
                .filter((t) => t !== "unclassified")
                .map((t) => (
                  <span key={t} className="chip">
                    {TAG_LABELS[t] ?? t}
                  </span>
                ))}
            </p>
            {item.gameUrl && (
              <p className="mt-3 text-sm">
                <a className="font-medium" style={{ color: "var(--accent)" }} href={item.gameUrl} target="_blank" rel="noopener noreferrer">
                  View the game →
                </a>
              </p>
            )}
          </div>
        )}

        {viewingLine && (
          <div className="card">
            <h3 className="text-sm font-semibold">The engine&apos;s line — step through it</h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button className="btn text-sm" disabled={lineStep === 0} onClick={() => stepLine(lineStep - 1)}>
                ← Back
              </button>
              <button
                className="btn btn-primary text-sm"
                disabled={lineStep >= line.fens.length - 1}
                onClick={() => stepLine(lineStep + 1)}
              >
                Next move →
              </button>
              <span className="mono ml-auto text-xs text-ink-2">
                {lineStep}/{line.sans.length}
              </span>
            </div>
            <p className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-sm">
              {line.sans.map((san, i) => (
                <button
                  key={`${san}-${i}`}
                  onClick={() => stepLine(i + 1)}
                  className="mono cursor-pointer rounded px-1"
                  style={
                    lineStep === i + 1
                      ? { background: "var(--accent)", color: "var(--accent-ink)" }
                      : undefined
                  }
                >
                  {line.labels[i]}
                  {san}
                </button>
              ))}
            </p>
            <p className="mt-2 text-xs text-ink-3">
              Starts from the position you were given. Arrow keys step; Esc closes.
            </p>
            <button className="btn mt-3 text-sm" onClick={() => setLineStep(null)}>
              Close
            </button>
          </div>
        )}

        {/* Mobile has the same two actions directly under the board. */}
        <div className="hidden gap-2 md:flex">
          <button className="btn text-sm" disabled={boardLocked} onClick={() => submit(null)}>
            Show answer
          </button>
          <button className="btn btn-primary text-sm" disabled={!verdict} onClick={next}>
            Next
          </button>
        </div>
      </div>
      </div>
    </div>
  );
}
