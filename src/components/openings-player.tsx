"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import {
  FREE_COURSES,
  OPENING_LINES,
  REPERTOIRES,
  type OpeningLine,
  type Repertoire,
} from "@/lib/openings";
import { moveLabel } from "@/lib/opening-match";
import { BOARD_THEMES, HL, cburnettPieces, useBoardTheme } from "@/lib/board-theme";

type LineProgress = {
  attempts: number;
  learnedAt: string | null;
  dueOn: string | null;
  reps: number;
  retired: boolean;
  due: boolean;
};
type Evidence = {
  lineId: string;
  games: number;
  completed: number;
  playerDeviations: { ply: number; played: string; expected: string; count: number }[];
  opponentDeviations: { ply: number; played: string; count: number }[];
};
type FirstMoves = { white: { moves: string; games: number }[]; black: { moves: string; games: number }[] };
// learn = step through with notes; recall = play your side from memory.
type Mode = "learn" | "recall";

const REPLY_DELAY_MS = 350;

/** Each position of a line, replayed once so both modes can index into it. */
function walkLine(line: OpeningLine) {
  const chess = new Chess();
  const fens = [chess.fen()];
  const uci: string[] = [];
  for (const san of line.moves) {
    const mv = chess.move(san);
    fens.push(chess.fen());
    uci.push(mv.from + mv.to);
  }
  return { fens, uci };
}

export default function OpeningsPlayer() {
  const [progress, setProgress] = useState<Record<string, LineProgress>>({});
  const [evidence, setEvidence] = useState<Record<string, Evidence>>({});
  const [firstMoves, setFirstMoves] = useState<FirstMoves | null>(null);
  const [gamesScanned, setGamesScanned] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const [active, setActive] = useState<OpeningLine | null>(null);
  const [mode, setMode] = useState<Mode>("learn");
  // Plies already on the board.
  const [ply, setPly] = useState(0);
  const [misses, setMisses] = useState(0);
  // The move the player should have made, shown after a miss.
  const [hint, setHint] = useState<{ played: string; expected: string; uci: string } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  // Read at the start of a run: the reload after saving would otherwise
  // change what this run's result means while it is on screen.
  const [wasLearned, setWasLearned] = useState(false);
  const themeId = useBoardTheme();
  const epochRef = useRef(0);

  const load = useCallback(() => {
    fetch("/api/openings")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        setProgress(d.progress ?? {});
        setEvidence(d.evidence ?? {});
        setFirstMoves(d.firstMoves ?? null);
        setGamesScanned(d.gamesScanned ?? 0);
      })
      .catch(() => setLoadError(true));
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const walked = useMemo(() => (active ? walkLine(active) : null), [active]);
  const theme = BOARD_THEMES[themeId];

  const playerMovesAt = useCallback(
    (p: number, line: OpeningLine) => (p % 2 === 0) === (line.side === "white"),
    [],
  );

  const finish = useCallback(
    (line: OpeningLine, clean: boolean) => {
      setFinished(true);
      fetch("/api/openings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineId: line.id, clean, attemptId: crypto.randomUUID() }),
      })
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          load();
        })
        .catch(() => setSaveError(true));
    },
    [load],
  );

  /** Play the opponent's reply (and any further forced ones) after a beat. */
  const advanceOpponent = useCallback(
    (line: OpeningLine, from: number) => {
      const epoch = epochRef.current;
      if (from >= line.moves.length) return;
      if (playerMovesAt(from, line)) return;
      window.setTimeout(() => {
        if (epochRef.current !== epoch) return;
        setPly(from + 1);
      }, REPLY_DELAY_MS);
    },
    [playerMovesAt],
  );

  function start(line: OpeningLine, m: Mode) {
    epochRef.current++;
    setActive(line);
    setMode(m);
    setPly(0);
    setMisses(0);
    setHint(null);
    setSelected(null);
    setFinished(false);
    setSaveError(false);
    setWasLearned(!!progress[line.id]?.learnedAt);
    // Playing Black, White's first move is already on the board when you arrive.
    if (m === "recall") advanceOpponent(line, 0);
  }

  useEffect(() => {
    if (!active || mode !== "learn") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setPly((p) => Math.min(active.moves.length, p + 1));
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, mode]);

  function tryMove(from: string, to: string): boolean {
    if (!active || !walked || mode !== "recall" || finished) return false;
    if (ply >= active.moves.length || !playerMovesAt(ply, active)) return false;
    const board = new Chess(walked.fens[ply]);
    let mv;
    try {
      mv = board.move({ from, to, promotion: "q" });
    } catch {
      return false;
    }
    setSelected(null);
    if (mv.from + mv.to === walked.uci[ply]) {
      setHint(null);
      setPly(ply + 1);
      // Every line ends on the player's move, so this is where a run finishes.
      if (ply + 1 >= active.moves.length) finish(active, misses === 0);
      else advanceOpponent(active, ply + 1);
      return true;
    }
    // Wrong: count it once per position, show the move, and let them play it.
    if (!hint) setMisses((n) => n + 1);
    setHint({ played: mv.san, expected: active.moves[ply], uci: walked.uci[ply] });
    return false;
  }

  /* ---------------- list view ---------------- */
  if (!active) {
    const learned = OPENING_LINES.filter((l) => progress[l.id]?.learnedAt).length;
    const due = OPENING_LINES.filter((l) => progress[l.id]?.due);
    return (
      <div className="flex flex-col gap-6">
        <p className="text-sm text-ink-2">
          A small repertoire built for club players around 1000–1400: open, principled
          positions where the ideas matter more than memory. Learn a line once with the
          reasons, then play your side from memory — it comes back on the deck&apos;s
          spaced-repetition ladder until it sticks.
        </p>
        <p className="mono text-xs text-ink-2">
          learned {learned}/{OPENING_LINES.length}
          {due.length > 0 ? ` · ${due.length} due today` : ""}
          {gamesScanned > 0 ? ` · checked against your last ${gamesScanned} games` : ""}
        </p>
        {loadError && (
          <div className="card">
            <p className="text-sm">
              Couldn&apos;t load your progress — lines still work, results may not save.
            </p>
          </div>
        )}
        {due.length > 0 && (
          <div className="card border-l-4" style={{ borderLeftColor: "var(--accent)" }}>
            <p className="text-sm">
              <b>{due.length}</b> {due.length === 1 ? "line is" : "lines are"} due for recall.
            </p>
            <button className="btn btn-primary mt-2 text-sm" onClick={() => start(due[0], "recall")}>
              Recall {due[0].title} →
            </button>
          </div>
        )}
        {firstMoves && (firstMoves.white.length > 0 || firstMoves.black.length > 0) && (
          <div className="card">
            <h2 className="text-sm font-semibold">How you open now</h2>
            <p className="mt-1 text-sm text-ink-2">
              As White you play{" "}
              {firstMoves.white.map((f, i) => (
                <span key={f.moves}>
                  {i > 0 ? ", " : ""}
                  <b className="mono">1.{f.moves}</b> ({f.games})
                </span>
              ))}
              {firstMoves.white.length === 0 ? "—" : ""}. As Black you meet{" "}
              {firstMoves.black.map((f, i) => (
                <span key={f.moves}>
                  {i > 0 ? ", " : ""}
                  <b className="mono">1.{f.moves}</b> ({f.games})
                </span>
              ))}
              {firstMoves.black.length === 0 ? "—" : ""}.
            </p>
            <p className="mt-2 text-xs text-ink-3">
              Pick the repertoire below that is closest to what you already play — switching
              openings costs more than it gains at this level.
            </p>
          </div>
        )}

        {REPERTOIRES.map((rep) => (
          <RepertoireCard
            key={rep.id}
            rep={rep}
            progress={progress}
            evidence={evidence}
            onStart={start}
          />
        ))}

        <section>
          <h2 className="mb-2 text-lg">Free courses worth your time</h2>
          <p className="mb-3 text-sm text-ink-2">
            Hand-picked for this rating: free, short enough to finish, and teaching the same
            openings as the lines above.
          </p>
          <div className="flex flex-col gap-2">
            {FREE_COURSES.map((c) => (
              <a
                key={c.url}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="card block hover:brightness-[0.98]"
              >
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-semibold">{c.title}</span>
                  <span className="chip">{c.platform}</span>
                  {c.free !== "full" && <span className="chip">{c.free}</span>}
                </span>
                <span className="mt-1 block text-xs text-ink-3">
                  {c.author} · {c.length}
                </span>
                <span className="mt-2 block text-sm text-ink-2">{c.why}</span>
              </a>
            ))}
          </div>
        </section>
      </div>
    );
  }

  /* ---------------- board view ---------------- */
  const line = active;
  const fens = walked!.fens;
  const boardFen = fens[Math.min(ply, fens.length - 1)];
  const lastUci = ply > 0 ? walked!.uci[ply - 1] : null;
  const squareStyles: Record<string, React.CSSProperties> = {};
  if (lastUci) {
    squareStyles[lastUci.slice(0, 2)] = HL.lastMove;
    squareStyles[lastUci.slice(2, 4)] = HL.lastMove;
  }
  if (hint) {
    squareStyles[hint.uci.slice(0, 2)] = HL.best;
    squareStyles[hint.uci.slice(2, 4)] = HL.best;
  }
  const board = new Chess(boardFen);
  if (selected) {
    squareStyles[selected] = { ...squareStyles[selected], ...HL.selected };
    for (const m of board.moves({ square: selected as Square, verbose: true })) {
      squareStyles[m.to] = { ...squareStyles[m.to], ...(m.captured ? HL.captureRing : HL.moveDot) };
    }
  }
  const myColor = line.side === "white" ? "w" : "b";
  const canMove = mode === "recall" && !finished && ply < line.moves.length && playerMovesAt(ply, line);
  // In learn mode the note belongs to the move just played; in recall it is
  // shown only once the move is on the board, never as a spoiler.
  const note = ply > 0 ? line.notes[ply - 1] : undefined;
  const notationBase: React.CSSProperties = {
    fontSize: "11px",
    fontWeight: 600,
    fontFamily: "var(--font-plex-sans), sans-serif",
  };

  const moveList = (
    <p className="flex flex-wrap gap-x-1.5 gap-y-1 text-sm">
      {line.moves.map((san, i) => {
        const hidden = mode === "recall" && i >= ply;
        const label = i % 2 === 0 ? `${i / 2 + 1}.` : "";
        return (
          <button
            key={`${san}-${i}`}
            disabled={mode === "recall"}
            onClick={() => setPly(i + 1)}
            className="mono rounded px-1"
            style={
              ply === i + 1
                ? { background: "var(--accent)", color: "var(--accent-ink)" }
                : hidden
                  ? { color: "var(--ink-3)" }
                  : undefined
            }
          >
            {label}
            {hidden ? "…" : san}
          </button>
        );
      })}
    </p>
  );

  const back = () => {
    epochRef.current++;
    setActive(null);
  };

  return (
    <div className="flex flex-col items-start gap-6 md:flex-row md:gap-7">
      <div className="w-full min-w-0 md:max-w-[520px] md:flex-1 lg:max-w-[620px] lg:flex-[3] xl:max-w-[720px]">
        <div className="mb-2 flex items-baseline gap-3">
          <span className="min-w-0 text-base font-bold sm:text-lg" style={{ fontFamily: "var(--font-literata), Georgia, serif" }}>
            {line.title}
          </span>
          <span className="mono ml-auto whitespace-nowrap text-sm text-ink-3">
            {mode === "learn" ? "learn" : `misses ${misses}`} · {ply}/{line.moves.length}
          </span>
        </div>
        <Chessboard
          options={{
            position: boardFen,
            boardOrientation: line.side,
            pieces: cburnettPieces,
            squareStyles,
            allowDragging: canMove,
            canDragPiece: ({ piece }) => canMove && piece.pieceType[0] === myColor,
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
            onPieceDrop: ({ sourceSquare, targetSquare }) =>
              !!targetSquare && canMove && tryMove(sourceSquare, targetSquare),
            onSquareClick: ({ piece, square }) => {
              if (!canMove) return;
              if (selected === null) {
                if (piece && piece.pieceType[0] === myColor) setSelected(square);
              } else if (square === selected) {
                setSelected(null);
              } else if (piece && piece.pieceType[0] === myColor) {
                setSelected(square);
              } else if (!tryMove(selected, square)) {
                setSelected(null);
              }
            },
          }}
        />
        {mode === "learn" && (
          <div className="mt-2 flex items-center gap-2 rounded-lg p-2" style={{ background: "var(--surface)" }}>
            <button className="btn text-sm" disabled={ply === 0} onClick={() => setPly(ply - 1)}>
              ← Back
            </button>
            <button
              className="btn btn-primary text-sm"
              disabled={ply >= line.moves.length}
              onClick={() => setPly(ply + 1)}
            >
              Next move →
            </button>
            <span className="mono ml-auto text-xs text-ink-2">arrow keys step</span>
          </div>
        )}
      </div>

      <div className="flex w-full min-w-0 flex-col gap-4 md:flex-1 lg:flex-[2]">
        {finished && (
          <div className="card">
            <p
              className="text-lg font-bold"
              style={{
                fontFamily: "var(--font-literata), Georgia, serif",
                color: misses === 0 ? "var(--good)" : "var(--status-losing)",
              }}
            >
              {misses === 0
                ? "Clean from memory."
                : `${misses} ${misses === 1 ? "slip" : "slips"}${wasLearned ? " — back tomorrow." : "."}`}
            </p>
            <p className="mt-2 text-sm text-ink-2">
              {misses === 0
                ? wasLearned
                  ? "It moves up the ladder and comes back later."
                  : "Learned. It comes back tomorrow, then at longer and longer gaps."
                : wasLearned
                  ? "Step through it once more in Learn mode, then try again."
                  : "Not learned yet — that takes one clean run. Step through it in Learn mode and try again."}
            </p>
            {saveError && (
              <p className="mt-2 text-sm" style={{ color: "var(--status-losing)" }}>
                Couldn&apos;t save this attempt.
              </p>
            )}
          </div>
        )}
        <div className="card">
          <p className="flex flex-wrap items-center gap-2">
            <span className="chip">you play {line.side}</span>
            {line.kind === "trap" && <span className="chip">trap</span>}
          </p>
          <p className="mt-3 text-sm text-ink-2">{line.idea}</p>
          <div className="mt-3">{moveList}</div>
          {hint ? (
            <p className="mt-3 text-sm">
              Not <b className="mono">{hint.played}</b> here — the line plays{" "}
              <b className="mono">
                {moveLabel(ply)}
                {hint.expected}
              </b>
              {line.notes[ply] ? `: ${line.notes[ply]}` : "."} Play it to continue.
            </p>
          ) : (
            note && (
              <p className="mt-3 text-sm">
                <b className="mono">
                  {moveLabel(ply - 1)}
                  {line.moves[ply - 1]}
                </b>{" "}
                — {note}
              </p>
            )
          )}
          {canMove && !hint && <p className="mt-3 text-sm text-ink-3">Your move.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {mode === "learn" ? (
            <button className="btn btn-primary text-sm" onClick={() => start(line, "recall")}>
              Now play it from memory
            </button>
          ) : (
            <>
              <button className="btn text-sm" onClick={() => start(line, "recall")}>
                Restart
              </button>
              <button className="btn text-sm" onClick={() => start(line, "learn")}>
                Learn mode
              </button>
            </>
          )}
          <button className="btn text-sm" onClick={back}>
            Back to list
          </button>
        </div>
      </div>
    </div>
  );
}

function RepertoireCard({
  rep,
  progress,
  evidence,
  onStart,
}: {
  rep: Repertoire;
  progress: Record<string, LineProgress>;
  evidence: Record<string, Evidence>;
  onStart: (l: OpeningLine, m: Mode) => void;
}) {
  const lines = OPENING_LINES.filter((l) => l.repertoire === rep.id);
  const courses = FREE_COURSES.filter((c) => c.repertoires.includes(rep.id));
  const played = lines.reduce((n, l) => n + (evidence[l.id]?.games ?? 0), 0);
  return (
    <section>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h2 className="text-lg">{rep.name}</h2>
        <span className="chip">{rep.against}</span>
        {played > 0 && <span className="chip chip-adv">in {played} of your games</span>}
      </div>
      <p className="mt-1 text-sm text-ink-2">{rep.summary}</p>
      <div className="mt-3 flex flex-col gap-2">
        {lines.map((l) => {
          const st = progress[l.id];
          const ev = evidence[l.id];
          const slip = ev?.playerDeviations[0];
          const status = st?.retired
            ? "✓ retired"
            : st?.learnedAt
              ? st.dueOn
                ? `✓ learned · next ${new Date(st.dueOn).toLocaleDateString()}`
                : "✓ learned"
              : st?.attempts
                ? `${st.attempts} tries`
                : "";
          return (
            <div key={l.id} className="card flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{l.title}</span>
                {l.kind === "trap" && <span className="chip">trap</span>}
                {st?.due && (
                  <span
                    className="chip"
                    style={{ background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}
                  >
                    due today
                  </span>
                )}
                {status && !st?.due && <span className="text-sm text-ink-2">{status}</span>}
                <span className="ml-auto flex gap-2">
                  <button className="btn text-sm" onClick={() => onStart(l, "learn")}>
                    Learn
                  </button>
                  <button
                    className={`btn text-sm ${st?.due ? "btn-primary" : ""}`}
                    onClick={() => onStart(l, "recall")}
                  >
                    Play from memory
                  </button>
                </span>
              </div>
              {ev && (
                <p className="text-xs text-ink-2">
                  Reached in {ev.games} of your games.
                  {slip &&
                    ` You left it at ${moveLabel(slip.ply)}${slip.played} ${slip.count > 1 ? `(${slip.count}×)` : ""} — the line is ${moveLabel(slip.ply)}${slip.expected}.`}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {courses.length > 0 && (
        <p className="mt-2 text-xs text-ink-3">
          Go deeper (free):{" "}
          {courses.map((c, i) => (
            <span key={c.url}>
              {i > 0 ? " · " : ""}
              <a href={c.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>
                {c.title}
              </a>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
