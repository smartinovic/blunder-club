"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import TodayCard from "@/components/today-card";
import { runAnalysis, type RunProgress } from "@/lib/analysis/run";
import type { Platform } from "@/lib/types";

type Account = {
  id: number;
  platform: Platform;
  username: string;
  ratings: Record<string, number>;
  lastSyncedAt: string | null;
};

const PLATFORM_NAMES: Record<Platform, string> = {
  chesscom: "chess.com",
  lichess: "lichess",
};

type GameStats = {
  analyzed: number;
  total: number;
  skipped: number;
  unanalyzedByClass: Record<string, number>;
  totalByClass: Record<string, number>;
  analyzedByClass: Record<string, number>;
};

/* Analyze-class selection, persisted in localStorage as an external store so
   SSR renders the default and the saved selection takes over on hydration. */
const EMPTY_SELECTION: Record<string, boolean> = {};
let classSelection: Record<string, boolean> = EMPTY_SELECTION;
let classSelectionLoaded = false;
const classSelectionListeners = new Set<() => void>();

function getClassSelection(): Record<string, boolean> {
  if (!classSelectionLoaded) {
    classSelectionLoaded = true;
    try {
      const v = JSON.parse(localStorage.getItem("bc:analyzeClasses") ?? "null");
      if (v && typeof v === "object") classSelection = v;
    } catch {}
  }
  return classSelection;
}

function setClassSelection(next: Record<string, boolean>) {
  classSelection = next;
  try {
    localStorage.setItem("bc:analyzeClasses", JSON.stringify(next));
  } catch {}
  classSelectionListeners.forEach((l) => l());
}

function subscribeClassSelection(listener: () => void): () => void {
  classSelectionListeners.add(listener);
  return () => classSelectionListeners.delete(listener);
}

export default function DashboardClient() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [gameStats, setGameStats] = useState<GameStats | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const quickRunRef = useRef<((limit: number) => void) | null>(null);
  const quickStartedRef = useRef(false);

  const refresh = useCallback(async (): Promise<GameStats | null> => {
    try {
      const [aRes, gRes] = await Promise.all([fetch("/api/accounts"), fetch("/api/games?limit=1")]);
      if (!aRes.ok || !gRes.ok) throw new Error("load failed");
      const [a, g] = await Promise.all([aRes.json(), gRes.json()]);
      const stats: GameStats = {
        analyzed: g.analyzed,
        total: g.total,
        skipped: g.skipped ?? 0,
        unanalyzedByClass: g.unanalyzedByClass ?? {},
        totalByClass: g.totalByClass ?? {},
        analyzedByClass: g.analyzedByClass ?? {},
      };
      setAccounts(a.accounts ?? []);
      setGameStats(stats);
      return stats;
    } catch {
      setMessage("Couldn't load your dashboard — check your connection and reload.");
      return null;
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
  }, [refresh]);

  // First games just imported and nothing analyzed yet: analyze the newest
  // handful right away so the first session reaches a real insight fast.
  const handleSynced = useCallback(async () => {
    const stats = await refresh();
    if (
      stats &&
      stats.analyzed === 0 &&
      stats.total > 0 &&
      !quickStartedRef.current &&
      quickRunRef.current
    ) {
      quickStartedRef.current = true;
      quickRunRef.current(5);
    }
  }, [refresh]);

  return (
    <div className="flex flex-col gap-5">
      {message && (
        <div className="card border-l-4 text-sm" style={{ borderLeftColor: "var(--accent)" }}>
          {message}
        </div>
      )}
      <TodayCard />
      <AccountsCard accounts={accounts} onChanged={refresh} onSynced={handleSynced} setMessage={setMessage} />
      <AnalyzeCard
        gameStats={gameStats}
        onChanged={refresh}
        setMessage={setMessage}
        quickRunRef={quickRunRef}
      />
      <NextSteps gameStats={gameStats} />
      <DataCard />
    </div>
  );
}

/* ---------------- accounts + sync ---------------- */

function AccountsCard({
  accounts,
  onChanged,
  onSynced,
  setMessage,
}: {
  accounts: Account[] | null;
  onChanged: () => Promise<GameStats | null>;
  onSynced: () => Promise<void>;
  setMessage: (m: string | null) => void;
}) {
  const [platform, setPlatform] = useState<Platform>("chesscom");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function link(e: React.FormEvent) {
    e.preventDefault();
    if (!username.trim()) return;
    setBusy("link");
    setMessage(null);
    const res = await fetch("/api/accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform, username: username.trim() }),
    });
    const data = await res.json();
    setBusy(null);
    if (!res.ok) {
      setMessage(data.error ?? "Could not link the account.");
      return;
    }
    setUsername("");
    const moved = [
      data.archived ? `${data.archived} game${data.archived === 1 ? "" : "s"} from the previous username set aside` : "",
      data.restored ? `${data.restored} game${data.restored === 1 ? "" : "s"} from this username restored` : "",
    ].filter(Boolean);
    setMessage(
      `Linked ${PLATFORM_NAMES[platform]} account "${data.account.username}". Now sync it.` +
        (moved.length ? ` (${moved.join("; ")} — nothing was deleted.)` : ""),
    );
    await onChanged();
  }

  async function sync(p: Platform, full = false) {
    setBusy(`sync:${p}${full ? ":full" : ""}`);
    setMessage(full ? "Importing up to your 1,500 most recent games — this can take a minute…" : null);
    try {
      const res = await fetch("/api/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ platform: p, full }),
      });
      const data = await res.json();
      setMessage(
        res.ok
          ? `${full ? "History import" : "Synced"} ${PLATFORM_NAMES[p]}: ${data.inserted} new game${data.inserted === 1 ? "" : "s"} imported.${data.more ? " More games remain — sync again to keep filling in." : ""}${data.limitReached ? ` Storage limit reached (${Number(data.maxGames).toLocaleString()} games), so the oldest ones were not imported.` : ""}`
          : (data.error ?? "Sync failed."),
      );
    } catch {
      setMessage("Sync failed — check your connection and try again.");
    }
    setBusy(null);
    await onSynced();
  }

  async function unlink(p: Platform) {
    if (
      !confirm(
        `Unlink your ${PLATFORM_NAMES[p]} account? Imported games stay. If you later link a different username, those games are set aside rather than mixed into the new profile.`,
      )
    )
      return;
    await fetch("/api/accounts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ platform: p }),
    });
    await onChanged();
  }

  return (
    <div className="card">
      <h2 className="text-lg">Linked accounts</h2>
      {accounts === null ? (
        <p className="mt-2 text-sm text-ink-2">Loading…</p>
      ) : accounts.length === 0 ? (
        <p className="mt-2 text-sm text-ink-2">
          Link your chess.com or lichess username to start. Only public game data is read — no
          passwords, no OAuth.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {accounts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="chip">{PLATFORM_NAMES[a.platform]}</span>
              <span className="font-semibold">{a.username}</span>
              <span className="mono text-ink-3">
                {Object.entries(a.ratings ?? {})
                  .map(([k, v]) => `${k} ${v}`)
                  .join(" · ") || "unrated"}
              </span>
              <span className="text-ink-3">
                {a.lastSyncedAt ? `synced ${new Date(a.lastSyncedAt).toLocaleDateString()}` : "never synced"}
              </span>
              <span className="ml-auto flex flex-wrap gap-2">
                <button className="btn btn-primary text-xs" disabled={busy !== null} onClick={() => sync(a.platform)}>
                  {busy === `sync:${a.platform}` ? "Syncing…" : "Sync"}
                </button>
                <button
                  className="btn text-xs"
                  disabled={busy !== null}
                  title="Import up to your 1,500 most recent games"
                  onClick={() => sync(a.platform, true)}
                >
                  {busy === `sync:${a.platform}:full` ? "Importing…" : "Import history"}
                </button>
                <button className="btn text-xs" disabled={busy !== null} onClick={() => unlink(a.platform)}>
                  Unlink
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={link} className="mt-4 flex flex-wrap items-center gap-2">
        <select
          className="btn text-sm"
          value={platform}
          onChange={(e) => setPlatform(e.target.value as Platform)}
          aria-label="Platform"
        >
          <option value="chesscom">chess.com</option>
          <option value="lichess">lichess</option>
        </select>
        <input
          className="btn min-w-40 flex-1 text-sm font-normal"
          placeholder="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          aria-label="Username"
        />
        <button className="btn btn-primary text-sm" disabled={busy !== null || !username.trim()}>
          {busy === "link" ? "Checking…" : "Link account"}
        </button>
      </form>
    </div>
  );
}

/* ---------------- analysis ---------------- */

type Progress = { phase: "idle" | "running" | "done" } & RunProgress;

const IDLE_PROGRESS: Progress = {
  phase: "idle",
  gamesDone: 0,
  gamesTotal: 0,
  blundersFound: 0,
  gamesFailed: 0,
  currentPositions: "",
};

function AnalyzeCard({
  gameStats,
  onChanged,
  setMessage,
  quickRunRef,
}: {
  gameStats: GameStats | null;
  onChanged: () => Promise<GameStats | null>;
  setMessage: (m: string | null) => void;
  quickRunRef: React.MutableRefObject<((limit: number) => void) | null>;
}) {
  const [progress, setProgress] = useState<Progress>(IDLE_PROGRESS);
  const [stale, setStale] = useState(false);
  const classSel = useSyncExternalStore(
    subscribeClassSelection,
    getClassSelection,
    () => EMPTY_SELECTION,
  );
  const stopRef = useRef(false);
  const runningRef = useRef(false);

  // Every imported class shows, complete or not — coverage stays visible.
  const classes = Object.entries(gameStats?.totalByClass ?? {}).sort((a, b) => b[1] - a[1]);
  // A class is selected unless explicitly toggled off.
  const isOn = (k: string) => classSel[k] !== false;
  const selectedCount = classes
    .filter(([k]) => isOn(k))
    .reduce((sum, [k]) => sum + (gameStats?.unanalyzedByClass[k] ?? 0), 0);

  function toggleClass(k: string) {
    setClassSelection({ ...classSel, [k]: !isOn(k) });
  }

  async function run(maxGames?: number) {
    if (runningRef.current) return;
    runningRef.current = true;
    setMessage(
      maxGames ? "Analyzing your most recent games for a first look — keep this tab open…" : null,
    );
    stopRef.current = false;
    const picked = classes.filter(([k]) => isOn(k)).map(([k]) => k);
    if (classes.length > 0 && picked.length === 0) {
      setMessage("Pick at least one game type to analyze.");
      runningRef.current = false;
      return;
    }

    setProgress({ ...IDLE_PROGRESS, phase: "running" });
    const result = await runAnalysis({
      timeClasses: picked.length === classes.length ? null : picked,
      maxGames,
      shouldStop: () => stopRef.current,
      onProgress: (p) => setProgress({ phase: "running", ...p }),
      onBatchSaved: async () => {
        await onChanged();
      },
    });
    setProgress((prev) => ({ ...prev, phase: "done", currentPositions: "" }));

    if (result.staleClient) {
      // This page predates the running server build; nothing it analyzes can
      // be saved until it reloads.
      setStale(true);
      setMessage(null);
      runningRef.current = false;
      return;
    }

    // Seed a first plan if there isn't one. Never replace an existing plan:
    // that would restart its measurement period, and since analysis always
    // happens after the games were played, the targets could never be judged.
    let planUpdated = false;
    if (result.done > 0) {
      const planRes = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ auto: true }),
      });
      if (planRes.ok) {
        const planBody = await planRes.json().catch(() => null);
        planUpdated = planBody?.kept === false;
      }
    }
    await onChanged();
    const failedNote = result.failures.length
      ? ` ${result.failures.length} game${result.failures.length === 1 ? "" : "s"} could not be analyzed and ${result.failures.length === 1 ? "was" : "were"} skipped.`
      : "";
    setMessage(
      result.done === 0 && result.failures.length === 0
        ? "Nothing to analyze — sync first, or everything selected is already done."
        : result.stopped
          ? `Stopped. ${result.done} games analyzed this run (${result.found} blunders found) — progress is saved.${failedNote}`
          : maxGames
            ? `First look ready: ${result.done} games analyzed, ${result.found} blunders found. Head to Train to work on them, or analyze the rest below.${failedNote}`
            : `Analysis done: ${result.done} games, ${result.found} blunders found. Everything selected is analyzed.${planUpdated ? " Your plan has been rebuilt." : " Your plan is unchanged — it's graded on games you play from here on."}${failedNote}`,
    );
    runningRef.current = false;
  }

  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  // Navigating away must stop the batch: otherwise engines keep burning CPU
  // and progress updates fire against an unmounted component.
  useEffect(() => {
    return () => {
      stopRef.current = true;
    };
  }, []);
  useEffect(() => {
    quickRunRef.current = (limit: number) => void runRef.current(limit);
    return () => {
      quickRunRef.current = null;
    };
  }, [quickRunRef]);

  const running = progress.phase === "running";

  return (
    <div className="card">
      <h2 className="text-lg">Engine analysis</h2>
      {stale && (
        <div
          className="mt-3 rounded-lg border-l-4 p-3 text-sm"
          style={{ borderLeftColor: "var(--status-losing)", background: "var(--surface)" }}
        >
          <b>This page is out of date.</b> Blunder Club has been updated since you opened it, so
          nothing analyzed here can be saved. Reload to pick up the current version — your
          already-analyzed games are safe.
          <button className="btn btn-primary ml-2 mt-2 text-xs" onClick={() => window.location.reload()}>
            Reload now
          </button>
        </div>
      )}
      <p className="mt-2 text-sm text-ink-2">
        {gameStats
          ? `${gameStats.analyzed} of ${gameStats.total} imported games analyzed.${gameStats.skipped ? ` ${gameStats.skipped} couldn't be analyzed and ${gameStats.skipped === 1 ? "is" : "are"} skipped.` : ""}`
          : "Loading…"}{" "}
        Newest games go first and it keeps going until everything you selected is analyzed.
        Stockfish runs right here in your browser — keep the tab open while it works.
      </p>
      {gameStats && Object.keys(gameStats.totalByClass).length > 0 && (
        <p className="mono mt-2 text-xs text-ink-2">
          analyzed / imported:{" "}
          {Object.entries(gameStats.totalByClass)
            .sort((a, b) => b[1] - a[1])
            .map(([k, total]) => `${k} ${gameStats.analyzedByClass[k] ?? 0}/${total}`)
            .join(" · ")}
          {" — "}missing games? Use &quot;Import history&quot; on your account above.
        </p>
      )}
      {classes.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-2">
            Analyze:
          </span>
          {classes.map(([k, total]) => {
            const analyzed = gameStats?.analyzedByClass[k] ?? 0;
            const complete = analyzed >= total;
            return (
              <button
                key={k}
                className="chip cursor-pointer"
                aria-pressed={isOn(k)}
                title={complete ? `All ${total} ${k} games analyzed` : `${total - analyzed} ${k} games left`}
                style={
                  isOn(k)
                    ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
                    : { opacity: 0.6 }
                }
                onClick={() => toggleClass(k)}
              >
                {complete ? "✓ " : ""}
                {k} {analyzed}/{total}
              </button>
            );
          })}
        </div>
      )}
      {running && (
        <div className="mt-3">
          <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
            <div
              className="h-2 rounded-full transition-all"
              style={{
                background: "var(--accent)",
                width: `${progress.gamesTotal ? (100 * progress.gamesDone) / progress.gamesTotal : 0}%`,
              }}
            />
          </div>
          <p className="mono mt-2 text-xs text-ink-2">
            game {progress.gamesDone}/{progress.gamesTotal} · {progress.blundersFound} blunders found
            {progress.gamesFailed ? ` · ${progress.gamesFailed} failed` : ""} ·{" "}
            {progress.currentPositions}
          </p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          className="btn btn-primary text-sm"
          disabled={running || selectedCount === 0}
          onClick={() => void run()}
        >
          {running
            ? "Analyzing…"
            : selectedCount > 0
              ? `Analyze all selected (${selectedCount} games)`
              : "All caught up"}
        </button>
        {running && (
          <button className="btn text-sm" onClick={() => (stopRef.current = true)}>
            Stop after current games
          </button>
        )}
      </div>
    </div>
  );
}

function NextSteps({ gameStats }: { gameStats: { analyzed: number; total: number } | null }) {
  if (!gameStats?.analyzed) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Link href="/train" className="card block hover:brightness-[0.98]">
        <h3 className="text-base">Train →</h3>
        <p className="mt-1 text-sm text-ink-2">Today&apos;s deck of your own blunders.</p>
      </Link>
      <Link href="/plan" className="card block hover:brightness-[0.98]">
        <h3 className="text-base">Plan →</h3>
        <p className="mt-1 text-sm text-ink-2">Your weekly plan, rebuilt from the latest data.</p>
      </Link>
      <Link href="/report" className="card block hover:brightness-[0.98]">
        <h3 className="text-base">Report →</h3>
        <p className="mt-1 text-sm text-ink-2">Where, when, and how you go wrong.</p>
      </Link>
    </div>
  );
}

/* ---------------- your data ---------------- */

function DataCard() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function deleteAll() {
    if (
      !confirm(
        "Delete ALL your Blunder Club data — games, blunders, training history, plans? This cannot be undone.",
      )
    )
      return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/account", { method: "DELETE" });
      setNote(res.ok ? "All your data has been deleted." : "Deletion failed — try again.");
      if (res.ok) window.location.reload();
    } catch {
      setNote("Deletion failed — try again.");
    }
    setBusy(false);
  }

  return (
    <div className="card">
      <h2 className="text-lg">Your data</h2>
      <p className="mt-2 text-sm text-ink-2">
        Everything stored here comes from public game data plus your training history. Export it
        as JSON any time, or delete all of it. See the{" "}
        <Link href="/privacy" className="font-medium" style={{ color: "var(--accent)" }}>
          privacy note
        </Link>{" "}
        for what is stored.
      </p>
      {note && <p className="mt-2 text-sm">{note}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <a className="btn text-sm" href="/api/account/export" download>
          Export my data
        </a>
        <button className="btn text-sm" disabled={busy} onClick={deleteAll}>
          {busy ? "Deleting…" : "Delete all my data"}
        </button>
      </div>
    </div>
  );
}
