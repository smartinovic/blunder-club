"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import TimeClassPicker from "@/components/time-class-picker";
import { BOARD_THEMES, saveBoardTheme, useBoardTheme, type BoardThemeId } from "@/lib/board-theme";

export default function SettingsPage() {
  const themeId = useBoardTheme();
  const [note, setNote] = useState<string | null>(null);

  /** Keep the stored plan consistent with the choice straight away. */
  async function rebuildPlan(timeClass: string | null) {
    setNote(null);
    try {
      const res = await fetch("/api/plan", { method: "POST" });
      setNote(
        res.ok
          ? `Plan rebuilt from your ${timeClass ?? "recent"} games.`
          : `Analyze some ${timeClass ?? ""} games to build a plan.`,
      );
    } catch {
      setNote("Saved, but the plan couldn't be rebuilt — open the Plan page and retry.");
    }
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl">Settings</h1>

      <section className="card">
        <h2 className="text-lg">Board</h2>
        <p className="mt-1 text-sm text-ink-2">
          Used on every board in the app — training, drills, and fundamentals. Saved in this
          browser.
        </p>
        <div className="mt-4 flex flex-col gap-2" role="group" aria-label="Board theme">
          {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => {
            const t = BOARD_THEMES[id];
            const active = themeId === id;
            return (
              <button
                key={id}
                aria-pressed={active}
                onClick={() => saveBoardTheme(id)}
                className="flex cursor-pointer items-center gap-3 rounded-lg border p-2 text-left text-sm"
                style={{
                  borderColor: active ? "var(--accent)" : "var(--line)",
                  background: active ? "color-mix(in srgb, var(--accent) 10%, transparent)" : "transparent",
                }}
              >
                <span
                  className="h-8 w-14 shrink-0 rounded-sm"
                  style={{
                    background: `linear-gradient(90deg, ${t.light} 50%, ${t.dark} 50%)`,
                    outline: "1px solid var(--line)",
                  }}
                />
                <span className="font-medium">{t.label}</span>
                {active && <span className="ml-auto text-xs text-ink-3">in use</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2 className="text-lg">Time control you&apos;re training for</h2>
        <p className="mt-1 text-sm text-ink-2">
          Your plan, its targets, and the progress trend are all measured in this format —
          mixing formats hides real improvement. Defaults to whatever you&apos;ve been playing
          most recently.
        </p>
        <div className="mt-3">
          <TimeClassPicker onChanged={rebuildPlan} />
        </div>
        {note && <p className="mt-3 text-sm">{note}</p>}
      </section>

      <RecentProblems />

      <section className="card">
        <h2 className="text-lg">Your data</h2>
        <p className="mt-1 text-sm text-ink-2">
          Export or delete everything from the{" "}
          <Link href="/dashboard" className="font-medium" style={{ color: "var(--accent)" }}>
            dashboard
          </Link>
          . What&apos;s stored is listed in the{" "}
          <Link href="/privacy" className="font-medium" style={{ color: "var(--accent)" }}>
            privacy note
          </Link>
          .
        </p>
      </section>
    </div>
  );
}

type ClientError = {
  id: string;
  kind: string;
  message: string;
  createdAt: string | null;
};

/**
 * Client-side failures, which never reach the server logs on their own. This
 * is the whole monitoring surface for the browser half of the app: engine
 * workers that won't start, results that didn't save, unhandled rejections.
 */
function RecentProblems() {
  const [errors, setErrors] = useState<ClientError[] | null>(null);
  const [summary, setSummary] = useState<{ kind: string; n: number }[]>([]);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetch("/api/errors")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setErrors(d.errors ?? []);
          setSummary(d.summary ?? []);
        }
      })
      .catch(() => {});

  useEffect(() => {
    void Promise.resolve().then(load);
  }, []);

  if (!errors || errors.length === 0) return null;

  async function clear() {
    setBusy(true);
    await fetch("/api/errors", { method: "DELETE" }).catch(() => {});
    setErrors([]);
    setSummary([]);
    setBusy(false);
  }

  return (
    <section className="card">
      <h2 className="text-lg">Recent problems</h2>
      <p className="mt-1 text-sm text-ink-2">
        Failures your browser hit in the last two weeks — engine start-ups, saves that
        didn&apos;t land. Worth a look if training or analysis felt wrong.
      </p>
      <p className="mt-3 flex flex-wrap gap-1.5">
        {summary.map((s) => (
          <span key={s.kind} className="chip chip-adv">
            {s.kind}: {s.n}
          </span>
        ))}
      </p>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm">
        {errors.slice(0, 10).map((e) => (
          <li key={e.id} className="flex flex-wrap gap-x-2 text-ink-2">
            <span className="mono text-xs text-ink-3">
              {e.createdAt ? new Date(e.createdAt).toLocaleString() : "?"}
            </span>
            <span className="chip">{e.kind}</span>
            <span className="min-w-0 break-words">{e.message}</span>
          </li>
        ))}
      </ul>
      <button className="btn mt-3 text-sm" disabled={busy} onClick={clear}>
        {busy ? "Clearing…" : "Clear log"}
      </button>
    </section>
  );
}
