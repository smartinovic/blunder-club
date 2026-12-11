"use client";

import { useCallback, useEffect, useState } from "react";

export type TimeClassOption = { timeClass: string; analyzed: number; newest: string | null };
export type Prefs = {
  primaryTimeClass: string | null; // what is in effect (pinned or inferred)
  pinned: string | null; // explicit choice, null = inferred
  options: TimeClassOption[];
};

type Status = "loading" | "ready" | "saving" | "error";

/**
 * The time control the plan, its targets and the progress trend are measured
 * in. Shared by the Plan page and Settings so the two can't drift apart.
 *
 * "Auto" clears the pin and hands the choice back to inference (most recent
 * play); every other chip pins that format.
 */
export default function TimeClassPicker({
  onChanged,
  compact = false,
}: {
  /** Called after a successful save, so the page can rebuild what it shows. */
  onChanged?: (primaryTimeClass: string | null) => void | Promise<void>;
  compact?: boolean;
}) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/prefs");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPrefs(await res.json());
      setStatus("ready");
    } catch {
      setStatus("error");
      setNote("Couldn't load your time-control setting.");
    }
  }, []);

  useEffect(() => {
    // Deferred so the fetch's state updates never land synchronously inside
    // the effect body.
    void Promise.resolve().then(load);
  }, [load]);

  async function choose(timeClass: string | null) {
    if (!prefs) return;
    const previous = prefs;
    setStatus("saving");
    setNote(null);
    // Optimistic, but rolled back if the server refuses — a pin the server
    // never accepted must not keep claiming it is in effect.
    setPrefs({ ...prefs, pinned: timeClass, primaryTimeClass: timeClass ?? prefs.primaryTimeClass });
    try {
      const res = await fetch("/api/prefs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ primaryTimeClass: timeClass }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Re-read so an "Auto" choice shows the format inference actually picked.
      const fresh = await fetch("/api/prefs");
      const next: Prefs = fresh.ok ? await fresh.json() : previous;
      setPrefs(next);
      // Stay disabled until the caller's rebuild finishes too — re-enabling
      // first lets a second click save a pin whose rebuild is then skipped.
      await onChanged?.(next.primaryTimeClass);
      setStatus("ready");
    } catch {
      setPrefs(previous);
      setStatus("error");
      setNote("Couldn't save that — check your connection and try again.");
    }
  }

  if (status === "loading" || !prefs) {
    return <p className={compact ? "text-xs text-ink-3" : "mt-3 text-sm text-ink-3"}>Loading…</p>;
  }
  if (prefs.options.length === 0) {
    return (
      <p className={compact ? "text-xs text-ink-3" : "mt-3 text-sm text-ink-3"}>
        Nothing analyzed yet — sync and analyze some games first.
      </p>
    );
  }

  const busy = status === "saving";
  // A pin can outlive its data (games deleted): show it anyway, so the state
  // the footer describes is always visible and clearable.
  const options = prefs.options.some((o) => o.timeClass === prefs.pinned)
    ? prefs.options
    : prefs.pinned
      ? [...prefs.options, { timeClass: prefs.pinned, analyzed: 0, newest: null }]
      : prefs.options;
  const chip = (active: boolean) =>
    active
      ? { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }
      : undefined;

  return (
    <div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Time control">
        <button
          className="chip cursor-pointer"
          aria-pressed={prefs.pinned === null}
          disabled={busy}
          title="Follow whatever you've been playing most recently"
          style={chip(prefs.pinned === null)}
          onClick={() => choose(null)}
        >
          Auto{prefs.pinned === null && prefs.primaryTimeClass ? ` (${prefs.primaryTimeClass})` : ""}
        </button>
        {options.map((o) => (
          <button
            key={o.timeClass}
            className="chip cursor-pointer"
            aria-pressed={prefs.pinned === o.timeClass}
            disabled={busy}
            title={
              o.newest
                ? `${o.analyzed} analyzed · latest ${new Date(o.newest).toLocaleDateString()}`
                : `${o.analyzed} analyzed`
            }
            style={chip(prefs.pinned === o.timeClass)}
            onClick={() => choose(o.timeClass)}
          >
            {o.timeClass} ({o.analyzed})
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-3">
        {busy
          ? "Saving…"
          : prefs.pinned
            ? prefs.pinned === prefs.primaryTimeClass
              ? `Pinned to ${prefs.pinned}. Pick Auto to follow your recent games instead.`
              : `Pinned to ${prefs.pinned}, but there are no analyzed ${prefs.pinned} games — using ${prefs.primaryTimeClass ?? "your recent games"} until there are.`
            : `Following your recent games${prefs.primaryTimeClass ? ` — currently ${prefs.primaryTimeClass}` : ""}.`}
      </p>
      {note && (
        <p className="mt-1 text-xs" style={{ color: "var(--status-losing)" }}>
          {note}
        </p>
      )}
    </div>
  );
}
