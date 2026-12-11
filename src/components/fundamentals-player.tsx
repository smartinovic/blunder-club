"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import { Engine } from "@/lib/analysis/engine";
import { reportError } from "@/lib/report-error";
import { ENGINE_NODES } from "@/lib/types";
import {
  FUNDAMENTALS,
  FUNDAMENTAL_METHOD,
  GROUP_ORDER,
  decisiveWin,
  recommendedFor,
  type FundamentalPosition,
} from "@/lib/fundamentals";
import {
  BOARD_THEMES,
  HL,
  cburnettPieces,
  useBoardTheme,
} from "@/lib/board-theme";

type PositionProgress = {
  attempts: number;
  completedAt: string | null;
  dueOn: string | null;
  reps: number;
  secured: boolean;
  due: boolean;
};
type Prescription = {
  positionId: string;
  kind: "exact" | "family";
  blunders: number;
  lastPlayedAt: string | null;
  gameUrl: string | null;
};
type NextUnlock = { rating: number; positions: string[] } | null;
type Status = "playing" | "thinking" | "won" | "held" | "lost";

const WIN_SLIP_CP = 100; // below this (attacker POV) the win is gone
const DRAW_LOST_CP = -400; // below this (defender POV) the draw is gone
const CONVERT_FLOOR_CP = 0; // at or below this you are simply not better any more
const CONVERT_SLIPS_ALLOWED = 2; // consecutive reads below the floor before it counts

const DECISIVE_NOTE = {
  promoted: "The pawn queens — that is the technique. Mating with the new queen is its own position here.",
  // Deliberately vague about what is left: the bridge finish gives up the rook
  // for the pawn, while the other winning path trades the pawn for the rook.
  "defender-gone":
    "You won the rook and they have nothing left. The elementary mate from here is its own position in this curriculum.",
} as const;

const GOAL_CHIP: Record<FundamentalPosition["goal"], string> = {
  win: "win it",
  draw: "hold it",
  convert: "convert it",
};
const GOAL_JOB: Record<FundamentalPosition["goal"], string> = {
  win: "win this",
  draw: "hold the draw",
  convert: "keep the advantage",
};

export default function FundamentalsPlayer() {
  const [progress, setProgress] = useState<Record<string, PositionProgress>>({});
  const [rating, setRating] = useState<number | null>(null);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [nextUnlock, setNextUnlock] = useState<NextUnlock>(null);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [active, setActive] = useState<FundamentalPosition | null>(null);
  const [fen, setFen] = useState<string>("");
  const [status, setStatus] = useState<Status>("playing");
  const [endNote, setEndNote] = useState<string>("");
  const [userMoves, setUserMoves] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [lastEngineMove, setLastEngineMove] = useState<string | null>(null);
  // Model-line walkthrough: null = playing, otherwise the ply being shown.
  const [methodStep, setMethodStep] = useState<number | null>(null);
  // What the losing move was, and what the engine would have played instead.
  const [mistake, setMistake] = useState<{
    playedSan: string;
    bestSan: string;
    fen: string;
    line: string[];
  } | null>(null);
  // When set, the walkthrough shows the correction rather than the model game.
  const [showingFix, setShowingFix] = useState(false);
  const themeId = useBoardTheme();
  const chessRef = useRef<Chess | null>(null);
  const engineRef = useRef<Engine | null>(null);
  // Bumped on every start()/reset — a stale engine reply from a previous
  // attempt must never touch the fresh position.
  const epochRef = useRef(0);
  // Synchronous re-entry guard (a click and a drop can fire from one gesture).
  const busyRef = useRef(false);
  // Consecutive engine reads that put a "convert" position below the floor.
  const slipRef = useRef(0);

  const load = useCallback(() => {
    fetch("/api/fundamentals")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        setProgress(d.progress ?? {});
        setRating(d.rating ?? null);
        setPrescriptions(d.prescriptions ?? []);
        setNextUnlock(d.nextUnlock ?? null);
      })
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
    return () => engineRef.current?.terminate();
  }, [load]);

  const theme = BOARD_THEMES[themeId];
  const recommended = recommendedFor(rating);
  const method = active ? FUNDAMENTAL_METHOD[active.id] : undefined;

  // Every position along the model line, so it can be stepped by hand.
  const modelLine = useMemo(() => {
    // Either the taught technique, or the line that would have saved the
    // position the player just lost.
    const source = showingFix && mistake ? { fen: mistake.fen, line: mistake.line } : null;
    const fen0 = source?.fen ?? active?.fen;
    const sanList = source?.line ?? method?.line;
    if (!fen0 || !sanList?.length)
      return { fens: [], sans: [], moves: [] as string[], labels: [] as string[] };
    const walk = new Chess(fen0);
    const fens = [fen0];
    const sans: string[] = [];
    const moves: string[] = [];
    const labels: string[] = [];
    for (const san of sanList) {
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
      // Number from the position, not from the array index: these lines can
      // start with Black to move, and "1.Ke6" for a black move is nonsense.
      labels.push(turn === "w" ? `${num}.` : labels.length === 0 ? `${num}...` : "");
    }
    return { fens, sans, moves, labels };
  }, [active, method, mistake, showingFix]);
  const viewingMethod = methodStep !== null;
  const boardFen = viewingMethod ? (modelLine.fens[methodStep] ?? fen) : fen;

  // Derived board for rendering — refs stay out of render.
  const displayChess = useMemo(() => {
    try {
      return boardFen ? new Chess(boardFen) : null;
    } catch {
      return null;
    }
  }, [boardFen]);

  function start(p: FundamentalPosition) {
    epochRef.current++;
    busyRef.current = false;
    slipRef.current = 0;
    chessRef.current = new Chess(p.fen);
    if (!engineRef.current || engineRef.current.isDead) {
      engineRef.current = new Engine(ENGINE_NODES);
    }
    setActive(p);
    setFen(p.fen);
    setStatus("playing");
    setEndNote("");
    setEngineNote(null);
    setSaveError(false);
    setUserMoves(0);
    setSelected(null);
    setLastEngineMove(null);
    setMethodStep(null);
    setMistake(null);
    setShowingFix(false);
  }

  const finish = useCallback(
    (result: Status, note: string, p: FundamentalPosition) => {
      setStatus(result);
      setEndNote(note);
      const completed = result === "won" || result === "held";
      fetch("/api/fundamentals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ positionId: p.id, completed, attemptId: crypto.randomUUID() }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          // Re-read so the new re-verification date (or demotion) is what the
          // list shows, rather than a guess made on the client.
          load();
        })
        .catch(() => setSaveError(true));
    },
    [load],
  );

  const stepMethod = useCallback(
    (i: number) => setMethodStep(Math.max(0, Math.min(modelLine.fens.length - 1, i))),
    [modelLine.fens.length],
  );

  useEffect(() => {
    if (methodStep === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") stepMethod(methodStep + 1);
      if (e.key === "ArrowLeft") stepMethod(methodStep - 1);
      if (e.key === "Escape") setMethodStep(null);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [methodStep, stepMethod]);

  async function tryUserMove(from: string, to: string): Promise<boolean> {
    const p = active;
    const chess = chessRef.current;
    if (!p || !chess || status !== "playing" || busyRef.current) return false;
    const legal = chess.moves({ verbose: true }).some((m) => m.from === from && m.to === to);
    if (!legal) return false;
    busyRef.current = true;
    const epoch = epochRef.current;

    // Kept so a failure can be explained: what did the position look like
    // before this move, and what was played?
    const beforeFen = chess.fen();
    const played = chess.move({ from, to, promotion: "q" });
    const nMoves = userMoves + 1;
    setUserMoves(nMoves);
    setFen(chess.fen());
    setLastEngineMove(from + to); // show the move just made, not the previous reply
    setSelected(null);
    setEngineNote(null);

    const done = (result: Status, note: string) => {
      busyRef.current = false;
      finish(result, note, p);
      return true;
    };

    /**
     * "The win slipped away" is only half an answer. Re-analyse the position
     * as it stood before the move and show the move that held it, with the
     * continuation, so the failure teaches something.
     */
    const explainMistake = async () => {
      try {
        const engine = engineRef.current;
        if (!engine || engine.isDead) return;
        const ev = await engine.analyse(beforeFen);
        if (!ev.pv.length) return;
        const board = new Chess(beforeFen);
        const sans: string[] = [];
        for (const uci of ev.pv.slice(0, 8)) {
          const mv = board.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: uci[4] ?? "q",
          });
          if (!mv) break;
          sans.push(mv.san);
        }
        if (!sans.length) return;
        setMistake({ playedSan: played.san, bestSan: sans[0], fen: beforeFen, line: sans });
      } catch {
        // No explanation is better than a wrong one.
      }
    };

    // End states created by the user's own move.
    if (chess.isCheckmate()) {
      return done(
        p.goal === "draw" ? "held" : "won",
        p.goal === "win"
          ? "Checkmate — technique complete."
          : p.goal === "convert"
            ? "Checkmate. Converting it all the way is the best possible answer."
            : "You even won it. That counts.",
      );
    }
    if (chess.isDraw() || chess.isStalemate()) {
      if (p.goal === "draw") return done("held", "Drawn by rule. Defense held.");
      return done(
        "lost",
        chess.isStalemate()
          ? "Stalemate — the classic tragedy. The win was there."
          : p.goal === "convert"
            ? "Drawn by rule — the advantage is gone."
            : "Drawn by rule — the win slipped away.",
      );
    }
    // A bare enemy king cannot be undone, so this one settles immediately. A
    // promotion has to survive the reply first, and is checked after it.
    if (
      p.goal === "win" &&
      p.winWhen === "decisive" &&
      decisiveWin(p.fen, chess.fen(), p.userColor) === "defender-gone"
    ) {
      return done("won", DECISIVE_NOTE["defender-gone"]);
    }

    // Engine replies.
    setStatus("thinking");
    let ev;
    try {
      let engine = engineRef.current;
      if (!engine || engine.isDead) {
        engine = new Engine(ENGINE_NODES);
        engineRef.current = engine;
      }
      ev = await engine.analyse(chess.fen());
    } catch (err) {
      reportError("engine", err instanceof Error ? err.message : "fundamentals engine failed", {
        positionId: p.id,
      });
      // Engine hiccup: roll the user's move back and let them retry.
      if (epochRef.current !== epoch) return true;
      chess.undo();
      setUserMoves(nMoves - 1);
      setFen(chess.fen());
      setStatus("playing");
      setEngineNote("The engine hiccuped — play that move again.");
      busyRef.current = false;
      return true;
    }
    // The position was reset or swapped while the engine was thinking —
    // this reply belongs to a board that no longer exists.
    if (epochRef.current !== epoch) return true;

    const sign = p.userColor === "white" ? 1 : -1;
    const userPov = sign * ev.cpWhite;

    if (p.goal === "win" && userPov < WIN_SLIP_CP) {
      void explainMistake();
      return done("lost", "The win slipped away — the engine says this is no longer winning.");
    }
    if (p.goal === "draw" && userPov < DRAW_LOST_CP) {
      void explainMistake();
      return done("lost", "The position is lost now — the defence cracked.");
    }
    if (p.goal === "convert") {
      // At this node budget the eval swings by a pawn in sharp positions, so a
      // single dip is noise, not a thrown-away advantage. Two in a row is real.
      slipRef.current = userPov < CONVERT_FLOOR_CP ? slipRef.current + 1 : 0;
      if (slipRef.current >= CONVERT_SLIPS_ALLOWED) {
        void explainMistake();
        return done("lost", "The advantage is gone — the engine calls this level now.");
      }
    }
    // The goal checks above already confirmed the position is still on track,
    // so a missing reply resolves in the player's favour for everything but a win.
    if (!ev.pv[0]) {
      return done(p.goal === "win" ? "lost" : "held", "No reply — position resolved.");
    }

    chess.move({ from: ev.pv[0].slice(0, 2), to: ev.pv[0].slice(2, 4), promotion: ev.pv[0][4] ?? "q" });
    setLastEngineMove(ev.pv[0]);
    setFen(chess.fen());

    // Now that the reply is on the board, a new queen that survived it is real.
    if (p.goal === "win" && p.winWhen === "decisive") {
      const how = decisiveWin(p.fen, chess.fen(), p.userColor);
      if (how) return done("won", DECISIVE_NOTE[how]);
    }

    if (chess.isCheckmate()) {
      return done("lost", "Checkmated. Reset and keep your king safer this time.");
    }
    if (chess.isDraw() || chess.isStalemate()) {
      return done(
        p.goal === "draw" ? "held" : "lost",
        p.goal === "draw"
          ? "Drawn by rule. Defense held."
          : p.goal === "convert"
            ? "Drawn by rule — the advantage is gone."
            : "Drawn by rule — the win slipped away.",
      );
    }
    if (nMoves >= p.moveBudget) {
      if (p.goal === "convert") {
        return done(
          "held",
          `Still clearly better after ${p.moveBudget} moves against best play. That is the conversion.`,
        );
      }
      return done(
        p.goal === "draw" ? "held" : "lost",
        p.goal === "draw"
          ? `You held for ${p.moveBudget} moves against best play. That's the draw.`
          : `Out of moves — the technique wins faster than ${p.moveBudget} moves. Reset and be more direct.`,
      );
    }
    setStatus("playing");
    busyRef.current = false;
    return true;
  }

  /* ---------------- list view ---------------- */
  if (!active) {
    const done = FUNDAMENTALS.filter((p) => progress[p.id]?.completedAt).length;
    const dueCount = FUNDAMENTALS.filter((p) => progress[p.id]?.due).length;
    const byPosition = new Map(prescriptions.map((pr) => [pr.positionId, pr]));

    // The whole curriculum fits on one screen, so everything that used to live
    // in separate "due" / "your games say" / "all cleared" cards is a chip on
    // the row it belongs to. One list, no position listed twice.
    return (
      <div className="flex flex-col gap-5">
        <p className="text-sm text-ink-2">
          Positions every improving player must be able to play out — against real resistance,
          on a real clock-free board. Win the won ones, hold the drawn ones, stay on top of the
          ones that are only an advantage.
        </p>
        <p className="mono text-xs text-ink-2">
          mastered {done}/{FUNDAMENTALS.length}
          {dueCount > 0 ? ` · ${dueCount} due for re-verification` : ""}
          {nextUnlock
            ? ` · next unlock at ${nextUnlock.rating}: ${nextUnlock.positions.join(", ")}`
            : ""}
        </p>
        {loadError && (
          <div className="card">
            <p className="text-sm">
              Couldn&apos;t load your progress — positions still work, results may not save.
            </p>
          </div>
        )}

        {GROUP_ORDER.map((group) => {
          const items = FUNDAMENTALS.filter((p) => p.group === group);
          if (!items.length) return null;
          return (
            <section key={group}>
              <h2 className="mb-2 text-lg">{group}</h2>
              <div className="flex flex-col gap-2">
                {items.map((p) => {
                  const st = progress[p.id];
                  const pr = byPosition.get(p.id);
                  const status = st?.secured
                    ? "✓ secured"
                    : st?.due
                      ? "due today"
                      : st?.completedAt
                        ? st.dueOn
                          ? `✓ mastered · recheck ${new Date(st.dueOn).toLocaleDateString()}`
                          : "✓ mastered"
                        : st?.attempts
                          ? `${st.attempts} tries`
                          : "";
                  return (
                    <button
                      key={p.id}
                      onClick={() => start(p)}
                      className="card flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 text-left hover:brightness-[0.98]"
                    >
                      <span className="font-semibold">{p.title}</span>
                      <span className="chip">{GOAL_CHIP[p.goal]}</span>
                      {st?.due && (
                        <span
                          className="chip"
                          style={{ background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}
                        >
                          due today
                        </span>
                      )}
                      {recommended.has(p.id) && !st?.completedAt && !st?.due && (
                        <span className="chip">for your level</span>
                      )}
                      {pr && (
                        <span className="chip chip-adv" title={`${pr.blunders} of your blunders`}>
                          {pr.kind === "exact" ? "you reached this" : "decides your endings"} ·{" "}
                          {pr.blunders}
                        </span>
                      )}
                      {status && !st?.due && (
                        <span className="ml-auto text-sm text-ink-2">{status}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    );
  }

  /* ---------------- play view ---------------- */
  const userColorChar = active.userColor === "white" ? "w" : "b";
  const squareStyles: Record<string, React.CSSProperties> = {};
  const shownMove = viewingMethod ? modelLine.moves[methodStep - 1] : lastEngineMove;
  if (shownMove) {
    squareStyles[shownMove.slice(0, 2)] = HL.lastMove;
    squareStyles[shownMove.slice(2, 4)] = HL.lastMove;
  }
  if (status === "playing" && displayChess?.inCheck()) {
    const kingSq = displayChess.findPiece({ type: "k", color: displayChess.turn() })[0];
    if (kingSq) squareStyles[kingSq] = { ...squareStyles[kingSq], ...HL.check };
  }
  if (selected && displayChess) {
    squareStyles[selected] = { ...squareStyles[selected], ...HL.selected };
    for (const m of displayChess.moves({ square: selected as Square, verbose: true })) {
      squareStyles[m.to] = { ...squareStyles[m.to], ...(m.captured ? HL.captureRing : HL.moveDot) };
    }
  }

  const notationBase: React.CSSProperties = {
    fontSize: "11px",
    fontWeight: 600,
    fontFamily: "var(--font-plex-sans), sans-serif",
  };
  const ended = status === "won" || status === "held" || status === "lost";
  const shortResult = !ended
    ? null
    : status === "won"
      ? "Won it."
      : status === "held"
        ? "Held it."
        : "Not this time.";

  /**
   * Names the position before you start and carries the result after. Above
   * the board on a desktop, below it on a phone — where you are looking once
   * you have moved, and where the buttons are.
   */
  const statusRow = (phone: boolean) => (
    <div className={`flex items-baseline gap-3 ${phone ? "mt-2 md:hidden" : "mb-2 hidden md:flex"}`}>
      <span
        className="min-w-0 text-base font-bold sm:text-lg"
        style={{
          fontFamily: "var(--font-literata), Georgia, serif",
          ...(phone && shortResult
            ? { color: status === "lost" ? "var(--status-losing)" : "var(--good)" }
            : {}),
        }}
      >
        {(phone && shortResult) || active.title}
      </span>
      <span className="mono ml-auto whitespace-nowrap text-sm text-ink-3">
        move {userMoves}/{active.moveBudget}
      </span>
    </div>
  );

  return (
    <div className="flex flex-col items-start gap-6 md:flex-row md:gap-7">
      <div className="w-full min-w-0 md:max-w-[520px] md:flex-1 lg:max-w-[620px] lg:flex-[3] xl:max-w-[720px] 2xl:max-w-[820px]">
        {statusRow(false)}
        <Chessboard
          options={{
            position: boardFen,
            boardOrientation: active.userColor,
            pieces: cburnettPieces,
            squareStyles,
            allowDragging: status === "playing" && !viewingMethod,
            canDragPiece: ({ piece }) =>
              status === "playing" && !viewingMethod && piece.pieceType[0] === userColorChar,
            lightSquareStyle: { backgroundColor: theme.light },
            darkSquareStyle: { backgroundColor: theme.dark },
            lightSquareNotationStyle: { ...notationBase, color: theme.lightCoord },
            darkSquareNotationStyle: { ...notationBase, color: theme.darkCoord },
            dropSquareStyle: { boxShadow: "inset 0 0 0 3px rgba(255, 255, 255, 0.65)" },
            showNotation: true,
            animationDurationInMs: 200,
            dragActivationDistance: 10,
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
            onPieceDrop: ({ sourceSquare, targetSquare }) => {
              if (!targetSquare || status !== "playing" || busyRef.current) return false;
              const chess = chessRef.current;
              if (!chess) return false;
              const legal = chess
                .moves({ verbose: true })
                .some((m) => m.from === sourceSquare && m.to === targetSquare);
              if (legal) void tryUserMove(sourceSquare, targetSquare);
              return legal;
            },
            onSquareClick: ({ piece, square }) => {
              if (status !== "playing" || busyRef.current) return;
              if (selected === null) {
                if (piece && piece.pieceType[0] === userColorChar) setSelected(square);
              } else if (square === selected) {
                setSelected(null);
              } else if (piece && piece.pieceType[0] === userColorChar) {
                setSelected(square);
              } else {
                void tryUserMove(selected, square).then((moved) => {
                  if (!moved) setSelected(null);
                });
              }
            },
          }}
        />

        {statusRow(true)}

        <div className="mt-2 flex flex-wrap gap-2 md:hidden">
          <button className="btn text-sm" onClick={() => start(active)}>
            Reset
          </button>
          {mistake && !viewingMethod && (
            <button
              className="btn text-sm"
              onClick={() => {
                setShowingFix(true);
                setMethodStep(0);
              }}
            >
              Show me that line
            </button>
          )}
          {modelLine.sans.length > 0 && !viewingMethod && !mistake && (
            <button
              className="btn text-sm"
              onClick={() => {
                setShowingFix(false);
                setMethodStep(0);
              }}
            >
              Show me the method
            </button>
          )}
          <button
            className="btn text-sm"
            onClick={() => {
              epochRef.current++;
              busyRef.current = false;
              engineRef.current?.terminate();
              engineRef.current = null;
              setActive(null);
            }}
          >
            Back to list
          </button>
        </div>

        {viewingMethod && (
          <div
            className="mt-2 flex items-center gap-2 rounded-lg p-2 md:hidden"
            style={{ background: "var(--surface)" }}
          >
            <button
              className="btn text-sm"
              disabled={methodStep === 0}
              onClick={() => stepMethod(methodStep - 1)}
            >
              ← Back
            </button>
            <button
              className="btn btn-primary text-sm"
              disabled={methodStep >= modelLine.fens.length - 1}
              onClick={() => stepMethod(methodStep + 1)}
            >
              Next move →
            </button>
            <span className="mono ml-auto text-xs text-ink-2">
              {methodStep}/{modelLine.sans.length}
            </span>
          </div>
        )}

      </div>

      <div className="flex w-full min-w-0 flex-col gap-4 md:flex-1 lg:flex-[2]">
        <div className="card">
          <p className="flex flex-wrap items-center gap-2">
            <span className="chip">your job: {GOAL_JOB[active.goal]}</span>
            <span className="chip">{active.userColor}</span>
          </p>
          <p className="mt-3 text-sm text-ink-2">{active.idea}</p>
          {method && (
            <>
              <h3 className="mt-4 text-sm font-semibold">The method</h3>
              <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-4 text-sm text-ink-2">
                {method.steps.map((st) => (
                  <li key={st}>{st}</li>
                ))}
              </ol>
            </>
          )}
        </div>

        {viewingMethod && (
          <div className="card">
            <h3 className="text-sm font-semibold">
              {showingFix ? "What you should have played — step through it" : "Model game — step through it"}
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button className="btn text-sm" disabled={methodStep === 0} onClick={() => stepMethod(methodStep - 1)}>
                ← Back
              </button>
              <button
                className="btn btn-primary text-sm"
                disabled={methodStep >= modelLine.fens.length - 1}
                onClick={() => stepMethod(methodStep + 1)}
              >
                Next move →
              </button>
              <span className="mono ml-auto text-xs text-ink-2">
                {methodStep}/{modelLine.sans.length}
              </span>
            </div>
            <p className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-sm">
              {modelLine.sans.map((san, i) => (
                <button
                  key={`${san}-${i}`}
                  onClick={() => stepMethod(i + 1)}
                  className="mono cursor-pointer rounded px-1"
                  style={
                    methodStep === i + 1
                      ? { background: "var(--accent)", color: "var(--accent-ink)" }
                      : undefined
                  }
                >
                  {modelLine.labels[i]}
                  {san}
                </button>
              ))}
            </p>
            <p className="mt-2 text-xs text-ink-3">
              {showingFix
                ? "From the position before your move, with the engine answering. Arrow keys step; Esc closes."
                : "Both sides played by the same engine you are facing, so this is the technique against real defence. Arrow keys step; Esc closes."}
            </p>
            <button
              className="btn mt-3 text-sm"
              onClick={() => {
                setMethodStep(null);
                setShowingFix(false);
              }}
            >
              Close and play it yourself
            </button>
          </div>
        )}

        {ended && (
          <div className="card order-first md:order-none">
            <p
              className="text-lg font-bold"
              style={{
                fontFamily: "var(--font-literata), Georgia, serif",
                color: status === "lost" ? "var(--status-losing)" : "var(--good)",
              }}
            >
              {status === "won" ? "Won it." : status === "held" ? "Held it." : "Not this time."}
            </p>
            <p className="mt-2 text-sm">{endNote}</p>
            {saveError && (
              <p className="mt-2 text-sm" style={{ color: "var(--status-losing)" }}>
                Couldn&apos;t save this attempt.
              </p>
            )}
            {mistake && (
              <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                <p className="text-sm">
                  You played <b className="mono">{mistake.playedSan}</b>. The move that held it was{" "}
                  <b className="mono">{mistake.bestSan}</b>.
                </p>
                {!viewingMethod && (
                  <button
                    className="btn mt-2 text-sm"
                    onClick={() => {
                      setShowingFix(true);
                      setMethodStep(0);
                    }}
                  >
                    Show me that line
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {status === "thinking" && <p className="text-sm text-ink-3">Engine is thinking…</p>}
        {engineNote && <p className="text-sm text-ink-2">{engineNote}</p>}

        <div className="hidden flex-wrap gap-2 md:flex">
          <button className="btn text-sm" onClick={() => start(active)}>
            Reset position
          </button>
          {modelLine.sans.length > 0 && !viewingMethod && (
            <button
              className="btn text-sm"
              onClick={() => {
                setShowingFix(false);
                setMethodStep(0);
              }}
            >
              Show me the method
            </button>
          )}
          <button
            className="btn btn-primary text-sm"
            onClick={() => {
              epochRef.current++;
              busyRef.current = false;
              // Leaving the board frees the engine worker; start() spins up a
              // fresh one. Otherwise a WASM instance idles per visited
              // position for the life of the page.
              engineRef.current?.terminate();
              engineRef.current = null;
              setActive(null);
            }}
          >
            Back to list
          </button>
        </div>
      </div>
    </div>
  );
}
