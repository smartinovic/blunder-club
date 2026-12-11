"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import type { DrillPuzzle } from "@/lib/drills";
import {
  BOARD_THEMES,
  HL,
  cburnettPieces,
  useBoardTheme,
} from "@/lib/board-theme";

type CycleStats = { correct: number; total: number; seconds: number };

type ProgramItem = {
  key: string;
  label: string;
  description: string;
  recommended: boolean;
  evidence: string | null;
  setSize: number;
  cycle: number;
  idx: number;
  curCorrect: number;
  cycles: CycleStats[];
};

type Stage = "loading" | "setup" | "solving" | "replying" | "solved" | "failed" | "cycle-done";

// Advancing before the result POST settles would load the *stale* index and
// report the next puzzle against it, so the server advances twice and a
// puzzle gets skipped. Next stays disabled until the write lands.
type SaveState = "idle" | "saving" | "error";

function fmtTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s % 60)).padStart(2, "0")}`;
}

function cycleLine(c: CycleStats, i: number): string {
  return `cycle ${i + 1}: ${Math.round((100 * c.correct) / c.total)}% in ${fmtTime(c.seconds)}`;
}

export default function DrillPlayer() {
  const [program, setProgram] = useState<ProgramItem[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [active, setActive] = useState<ProgramItem | null>(null);
  const [puzzles, setPuzzles] = useState<DrillPuzzle[]>([]);
  const [pi, setPi] = useState(0); // index within the set
  const [cycle, setCycle] = useState(1);
  const [sessionRight, setSessionRight] = useState(0);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [stage, setStage] = useState<Stage>("loading");
  const [fen, setFen] = useState("");
  const [orientation, setOrientation] = useState<"white" | "black">("white");
  const [selected, setSelected] = useState<string | null>(null);
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [lastCycles, setLastCycles] = useState<CycleStats[]>([]);
  // Solution walkthrough: null = playing, otherwise the ply being shown.
  const [solutionStep, setSolutionStep] = useState<number | null>(null);
  // Seconds on the puzzle in hand. Woodpecker is a speed method — the whole
  // point is each cycle faster than the last — so the clock belongs on screen,
  // not just in the cycle summary afterwards.
  const [elapsed, setElapsed] = useState(0);
  const [lastTime, setLastTime] = useState<number | null>(null);
  // What was played versus what the puzzle wanted, named rather than implied.
  const [missed, setMissed] = useState<{ played: string; wanted: string } | null>(null);
  const [solution, setSolution] = useState<{
    fens: string[];
    sans: string[];
    lastMoves: string[];
    labels: string[];
  }>({ fens: [], sans: [], lastMoves: [], labels: [] });
  const themeId = useBoardTheme();
  const chessRef = useRef<Chess | null>(null);
  const solRef = useRef<string[]>([]);
  const ptrRef = useRef(0); // next expected index in solution
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set synchronously alongside setStage so rapid double events (a click and
  // a drop from one gesture, moves during the scripted reply) can't slip in
  // before React re-renders. One report per puzzle, enforced here.
  const stageRef = useRef<Stage>("loading");
  const reportedRef = useRef(false);

  useEffect(() => {
    fetch("/api/drills")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => setProgram(d.program ?? []))
      .catch(() => setLoadError(true));
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const theme = BOARD_THEMES[themeId];
  const viewing = solutionStep !== null;
  const boardFen = viewing ? (solution.fens[solutionStep] ?? fen) : fen;
  // Derived board for rendering — refs stay out of render.
  const displayChess = useMemo(() => {
    try {
      return boardFen ? new Chess(boardFen) : null;
    } catch {
      return null;
    }
  }, [boardFen]);

  useEffect(() => {
    if (stage !== "solving") return;
    setElapsed((Date.now() - startRef.current) / 1000);
    const id = setInterval(() => setElapsed((Date.now() - startRef.current) / 1000), 250);
    return () => clearInterval(id);
  }, [stage]);

  const setStageSync = useCallback((s: Stage) => {
    stageRef.current = s;
    setStage(s);
  }, []);

  function applyMove(uci: string) {
    const chess = chessRef.current!;
    chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
    setFen(chess.fen());
    setLastMove(uci);
  }

  const loadPuzzle = useCallback(
    (set: DrillPuzzle[], index: number) => {
      const p = set[index];
      if (!p) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      const chess = new Chess(p.fen);
      chessRef.current = chess;
      solRef.current = p.moves.split(" ");
      ptrRef.current = 0;
      // Precompute every position along the solution so it can be stepped
      // through by hand instead of flashing past.
      const walk = new Chess(p.fen);
      const fens = [p.fen];
      const sans: string[] = [];
      const lastMoves: string[] = [];
      const labels: string[] = [];
      for (const uci of solRef.current) {
        const num = walk.moveNumber();
        const turn = walk.turn();
        const mv = walk.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
        fens.push(walk.fen());
        sans.push(mv.san);
        lastMoves.push(uci);
        // Puzzles routinely start with Black to move; number from the board.
        labels.push(turn === "w" ? `${num}.` : labels.length === 0 ? `${num}...` : "");
      }
      setSolution({ fens, sans, lastMoves, labels });
      setSolutionStep(null);
      reportedRef.current = false;
      setSave("idle");
      setElapsed(0);
      setLastTime(null);
      setMissed(null);
      setFen(p.fen);
      setLastMove(null);
      setSelected(null);
      setOrientation(chess.turn() === "w" ? "black" : "white");
      setStageSync("setup");
      // The opponent's setup move plays itself, then the clock starts.
      timerRef.current = setTimeout(() => {
        applyMove(solRef.current[0]);
        ptrRef.current = 1;
        startRef.current = Date.now();
        setStageSync("solving");
      }, 500);
    },
    [setStageSync],
  );

  async function openCategory(item: ProgramItem) {
    setStageSync("loading");
    setActive(item);
    setSessionRight(0);
    setSessionTotal(0);
    try {
      const r = await fetch(`/api/drills?category=${item.key}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      setPuzzles(d.puzzles ?? []);
      setPi(d.progress.idx ?? 0);
      setCycle(d.progress.cycle ?? 1);
      setLastCycles(d.progress.cycles ?? []);
      loadPuzzle(d.puzzles ?? [], d.progress.idx ?? 0);
    } catch {
      setActive(null);
      setLoadError(true);
    }
  }

  const report = useCallback(
    async (correct: boolean) => {
      if (!active || reportedRef.current) return;
      reportedRef.current = true;
      setSave("saving");
      const seconds = (Date.now() - startRef.current) / 1000;
      setLastTime(seconds);
      setSessionTotal((t) => t + 1);
      if (correct) setSessionRight((r) => r + 1);
      // Same attemptId on the retry: if the first attempt committed but the
      // response was lost, the server replays it instead of advancing twice.
      const attemptId = crypto.randomUUID();
      const body = JSON.stringify({ category: active.key, correct, seconds, attemptId });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch("/api/drills", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
          });
          if (!res.ok) continue;
          const d = await res.json();
          setCycle(d.cycle);
          setLastCycles(d.cycles ?? []);
          if (d.cycleFinished) {
            setStageSync("cycle-done");
            setPi(0);
          } else {
            setPi(d.idx);
          }
          setSave("idle");
          return;
        } catch {}
      }
      setSave("error");
    },
    [active, setStageSync],
  );

  const tryMove = (from: string, to: string): boolean => {
    const chess = chessRef.current;
    // stageRef, not stage: input stays locked the instant a verdict lands or
    // the scripted opponent reply is pending, before React re-renders.
    if (!chess || stageRef.current !== "solving") return false;
    const legal = chess.moves({ verbose: true }).some((m) => m.from === from && m.to === to);
    if (!legal) return false;
    const expected = solRef.current[ptrRef.current];
    setSelected(null);

    // Lichess's own rule: any move that mates solves the puzzle. Mate-in-1/2
    // and back-rank sets regularly have alternatives to the stored line.
    const probe = new Chess(chess.fen());
    probe.move({ from: from as Square, to: to as Square, promotion: "q" });
    if (probe.isCheckmate()) {
      chess.move({ from: from as Square, to: to as Square, promotion: "q" });
      setFen(chess.fen());
      setLastMove(from + to);
      ptrRef.current = solRef.current.length;
      setStageSync("solved");
      void report(true);
      return true;
    }

    if (from + to === expected.slice(0, 4)) {
      applyMove(expected); // use the solution's promotion piece if any
      ptrRef.current += 1;
      if (ptrRef.current >= solRef.current.length) {
        setStageSync("solved");
        void report(true);
      } else {
        // Scripted opponent reply — input locked until it lands.
        setStageSync("replying");
        timerRef.current = setTimeout(() => {
          applyMove(solRef.current[ptrRef.current]);
          ptrRef.current += 1;
          if (ptrRef.current >= solRef.current.length) {
            setStageSync("solved");
            void report(true);
          } else {
            setStageSync("solving");
          }
        }, 350);
      }
    } else {
      const playedMove = chess.move({ from: from as Square, to: to as Square, promotion: "q" });
      setFen(chess.fen());
      setLastMove(from + to);
      chess.undo();
      // The expected move as SAN, so the failure says what was wanted.
      try {
        const probe = new Chess(chess.fen());
        const want = probe.move({
          from: expected.slice(0, 2),
          to: expected.slice(2, 4),
          promotion: expected[4] ?? "q",
        });
        setMissed({ played: playedMove.san, wanted: want.san });
      } catch {
        setMissed(null);
      }
      setStageSync("failed");
      // The answer used to auto-play at 450ms a move, which is far too fast to
      // learn anything from. It waits for "See solution" now.
      timerRef.current = setTimeout(() => setFen(chess.fen()), 600);
      void report(false);
    }
    return true;
  };

  const next = useCallback(() => {
    if (stage === "cycle-done") {
      loadPuzzle(puzzles, 0);
    } else {
      loadPuzzle(puzzles, pi);
    }
  }, [stage, puzzles, pi, loadPuzzle]);

  /** Leaving the set must not leave a scripted-reply timer running. */
  const leaveCategory = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    stageRef.current = "loading";
    setActive(null);
  }, []);

  const stepTo = useCallback(
    (i: number) => setSolutionStep(Math.max(0, Math.min(solution.fens.length - 1, i))),
    [solution.fens.length],
  );

  // Keyboard "n"/Enter must respect the same in-flight guard as the button.
  const canAdvance = save !== "saving" && (stage === "solved" || stage === "failed" || stage === "cycle-done");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (solutionStep !== null) {
        // Arrow keys walk the solution — the whole point is going at your pace.
        if (e.key === "ArrowRight") return stepTo(solutionStep + 1);
        if (e.key === "ArrowLeft") return stepTo(solutionStep - 1);
        if (e.key === "Escape") return setSolutionStep(null);
      }
      if ((e.key === "n" || e.key === "Enter") && canAdvance) next();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [canAdvance, next, solutionStep, stepTo]);

  /* ---------------- list view ---------------- */
  if (!active) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-ink-2">
          Woodpecker training on curated puzzle sets (lichess open database), chosen by what
          your own games say you lack. Solve the same 60-puzzle set in cycles — the goal is
          each cycle faster and cleaner than the last, until the pattern is reflex.
        </p>
        {loadError ? (
          <div className="card">
            <p className="text-sm">Couldn&apos;t load your drill program.</p>
            <button
              className="btn btn-primary mt-3 text-sm"
              onClick={() => {
                setLoadError(false);
                setProgram(null);
                fetch("/api/drills")
                  .then((r) => {
                    if (!r.ok) throw new Error(`HTTP ${r.status}`);
                    return r.json();
                  })
                  .then((d) => setProgram(d.program ?? []))
                  .catch(() => setLoadError(true));
              }}
            >
              Retry
            </button>
          </div>
        ) : program === null ? (
          <p className="text-ink-2">Loading your program…</p>
        ) : (
          program.map((item) => (
            <button
              key={item.key}
              onClick={() => openCategory(item)}
              className="card flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 text-left hover:brightness-[0.98]"
            >
              <span className="font-semibold">{item.label}</span>
              {item.recommended && (
                <span className="chip" style={{ background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}>
                  your weakness
                </span>
              )}
              <span className="mono ml-auto text-xs text-ink-2">
                cycle {item.cycle} · {item.idx}/{item.setSize}
              </span>
              <span className="w-full text-sm text-ink-2">
                {item.evidence ?? item.description}
              </span>
              {item.cycles.length > 0 && (
                <span className="mono w-full text-xs text-ink-3">
                  {item.cycles.slice(-3).map(cycleLine).join(" → ")}
                </span>
              )}
            </button>
          ))
        )}
      </div>
    );
  }

  /* ---------------- play view ---------------- */
  const userColorChar = orientation === "white" ? "w" : "b";
  const squareStyles: Record<string, React.CSSProperties> = {};
  const shownMove = viewing ? solution.lastMoves[solutionStep - 1] : lastMove;
  if (shownMove) {
    squareStyles[shownMove.slice(0, 2)] = HL.lastMove;
    squareStyles[shownMove.slice(2, 4)] = HL.lastMove;
  }
  if (stage === "solving" && displayChess?.inCheck()) {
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
  const meta = active;
  const prevCycle = lastCycles[lastCycles.length - 1];

  // The same result in one phone-width line, including the move you missed.
  const shortResult =
    stage === "solved"
      ? `Solved${lastTime !== null ? ` in ${lastTime.toFixed(1)}s` : ""}.`
      : stage === "failed"
        ? missed
          ? `Not that one — it was ${missed.wanted}.`
          : "Not that one."
        : null;

  /**
   * Labels the set before the move and carries the result after it. Above the
   * board on a desktop, below it on a phone — where you are already looking
   * once you have moved, and where the buttons are.
   */
  const statusRow = (phone: boolean) => (
    <div className={`flex items-baseline gap-3 ${phone ? "mt-2 md:hidden" : "mb-2 hidden md:flex"}`}>
      <span
        className="min-w-0 text-base font-bold sm:text-lg"
        style={{
          fontFamily: "var(--font-literata), Georgia, serif",
          ...(phone && shortResult
            ? { color: stage === "solved" ? "var(--good)" : "var(--status-losing)" }
            : {}),
        }}
      >
        {(phone && shortResult) || `${meta.label} — ${orientation} to move`}
      </span>
      <span className="mono ml-auto whitespace-nowrap text-sm text-ink-3">
        cycle {cycle} · {Math.min(pi + 1, puzzles.length)}/{puzzles.length}
        {stage === "solving" || stage === "replying" ? (
          <span style={{ color: "var(--accent)" }}> · {elapsed.toFixed(1)}s</span>
        ) : lastTime !== null ? (
          <span> · {lastTime.toFixed(1)}s</span>
        ) : null}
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
            boardOrientation: orientation,
            pieces: cburnettPieces,
            squareStyles,
            allowDragging: stage === "solving" && !viewing,
            canDragPiece: ({ piece }) =>
              stage === "solving" && !viewing && piece.pieceType[0] === userColorChar,
            lightSquareStyle: { backgroundColor: theme.light },
            darkSquareStyle: { backgroundColor: theme.dark },
            lightSquareNotationStyle: { ...notationBase, color: theme.lightCoord },
            darkSquareNotationStyle: { ...notationBase, color: theme.darkCoord },
            dropSquareStyle: { boxShadow: "inset 0 0 0 3px rgba(255, 255, 255, 0.65)" },
            showNotation: true,
            animationDurationInMs: 180,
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
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              targetSquare ? tryMove(sourceSquare, targetSquare) : false,
            onSquareClick: ({ piece, square }) => {
              if (stageRef.current !== "solving") return;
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

        <div className="mt-2 flex flex-wrap gap-2 md:hidden">
          {!viewing && (stage === "failed" || stage === "solved") && solution.sans.length > 0 && (
            <button className="btn text-sm" onClick={() => setSolutionStep(0)}>
              See solution
            </button>
          )}
          <button
            className="btn btn-primary flex-1 text-sm"
            disabled={
              save === "saving" ||
              stage === "solving" ||
              stage === "setup" ||
              stage === "replying" ||
              stage === "loading"
            }
            onClick={next}
          >
            {save === "saving" ? "Saving…" : stage === "cycle-done" ? `Start cycle ${cycle}` : "Next"}
          </button>
          <button className="btn text-sm" onClick={leaveCategory}>
            Back to program
          </button>
        </div>

        {viewing && (
          <div
            className="mt-2 flex items-center gap-2 rounded-lg p-2 md:hidden"
            style={{ background: "var(--surface)" }}
          >
            <button
              className="btn text-sm"
              disabled={solutionStep === 0}
              onClick={() => stepTo(solutionStep - 1)}
            >
              ← Back
            </button>
            <button
              className="btn btn-primary text-sm"
              disabled={solutionStep >= solution.fens.length - 1}
              onClick={() => stepTo(solutionStep + 1)}
            >
              Next move →
            </button>
            <span className="mono ml-auto text-xs text-ink-2">
              {solutionStep}/{solution.sans.length}
            </span>
          </div>
        )}

      </div>

      <div className="flex w-full min-w-0 flex-col gap-4 md:flex-1 lg:flex-[2]">
        <div className="card text-sm">
          <p className="flex flex-wrap gap-2">
            <span className="chip">{meta.label}</span>
            {meta.evidence && <span className="chip chip-adv">{meta.evidence}</span>}
          </p>
          <p className="mono mt-3 text-xs text-ink-2">
            this session: {sessionRight}/{sessionTotal}
            {prevCycle ? ` · last full cycle: ${cycleLine(prevCycle, lastCycles.length - 1)}` : ""}
          </p>
        </div>

        {stage === "solved" && (
          <div className="card order-first md:order-none">
            <p className="text-lg font-bold" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--good)" }}>
              Solved{lastTime !== null ? ` in ${lastTime.toFixed(1)}s` : ""}.
            </p>
          </div>
        )}
        {stage === "failed" && (
          <div className="card order-first md:order-none">
            <p className="text-lg font-bold" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--status-losing)" }}>
              Not that one.
            </p>
            {missed && (
              <p className="mt-1 text-sm">
                You played <b className="mono">{missed.played}</b>. The move was{" "}
                <b className="mono">{missed.wanted}</b>.
              </p>
            )}
            <p className="mt-1 text-sm text-ink-2">
              Step through the answer at your own pace, then move on.
            </p>
          </div>
        )}
        {stage === "cycle-done" && (
          <div className="card order-first md:order-none">
            <p className="text-lg font-bold" style={{ fontFamily: "var(--font-literata), Georgia, serif", color: "var(--good)" }}>
              Cycle {cycle - 1} complete.
            </p>
            <p className="mono mt-2 text-sm">{lastCycles.map(cycleLine).join(" → ")}</p>
            <p className="mt-2 text-sm text-ink-2">
              Same set again — the woodpecker way. Aim for faster and cleaner.
            </p>
          </div>
        )}
        {save === "error" && (
          <div className="card">
            <p className="text-sm" style={{ color: "var(--status-losing)" }}>
              Couldn&apos;t save this result — the same puzzle will come up again.
            </p>
          </div>
        )}

        {viewing && (
          <div className="card">
            <div className="flex flex-wrap items-center gap-2">
              <button className="btn text-sm" disabled={solutionStep === 0} onClick={() => stepTo(solutionStep - 1)}>
                ← Back
              </button>
              <button
                className="btn btn-primary text-sm"
                disabled={solutionStep >= solution.fens.length - 1}
                onClick={() => stepTo(solutionStep + 1)}
              >
                Next move →
              </button>
              <span className="mono ml-auto text-xs text-ink-2">
                {solutionStep}/{solution.sans.length}
              </span>
            </div>
            <p className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-sm">
              {solution.sans.map((san, i) => (
                <button
                  key={`${san}-${i}`}
                  onClick={() => stepTo(i + 1)}
                  className="mono cursor-pointer rounded px-1"
                  style={
                    solutionStep === i + 1
                      ? { background: "var(--accent)", color: "var(--accent-ink)" }
                      : undefined
                  }
                >
                  {solution.labels[i]}
                  {san}
                </button>
              ))}
            </p>
            <p className="mt-2 text-xs text-ink-3">
              Arrow keys step too. The first move is your opponent&apos;s — yours is the second.
            </p>
            <button className="btn mt-3 text-sm" onClick={() => setSolutionStep(null)}>
              Close solution
            </button>
          </div>
        )}

        {/* Mobile carries these under the board instead. */}
        <div className="hidden flex-wrap gap-2 md:flex">
          {!viewing && (stage === "failed" || stage === "solved") && solution.sans.length > 0 && (
            <button className="btn text-sm" onClick={() => setSolutionStep(0)}>
              See solution
            </button>
          )}
          <button
            className="btn btn-primary text-sm"
            // Waiting on the write: advancing now would report the next
            // puzzle against a stale index and skip one.
            disabled={
              save === "saving" ||
              stage === "solving" ||
              stage === "setup" ||
              stage === "replying" ||
              stage === "loading"
            }
            onClick={next}
          >
            {save === "saving" ? "Saving…" : stage === "cycle-done" ? `Start cycle ${cycle}` : "Next"}
          </button>
          <button className="btn text-sm" onClick={leaveCategory}>
            Back to program
          </button>
        </div>
      </div>
    </div>
  );
}
