"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import TimeClassPicker from "@/components/time-class-picker";
import type { PlanContent } from "@/lib/plan";

export default function PlanPage() {
  const [plan, setPlan] = useState<PlanContent | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "empty" | "busy" | "error">("loading");
  const [activeTimeClass, setActiveTimeClass] = useState<string | null>(null);
  const [gamesSince, setGamesSince] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  async function regenerate() {
    setState("busy");
    try {
      const res = await fetch("/api/plan", { method: "POST" });
      if (res.ok) {
        const d = await res.json();
        setPlan(d.plan);
        setGeneratedAt(d.generatedAt);
        setGamesSince(d.gamesSincePlan ?? 0);
        setState("ready");
      } else {
        setState("empty");
      }
    } catch {
      setState("error");
    }
  }

  /** The picker saved a new choice — rebuild the plan around it. */
  async function onTimeClassChanged(timeClass: string | null) {
    setActiveTimeClass(timeClass);
    await regenerate();
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setActiveTimeClass(d.primaryTimeClass ?? null);
      })
      .catch(() => {});
    fetch("/api/plan")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (cancelled) return;
        if (d.plan) {
          setPlan(d.plan);
          setGeneratedAt(d.generatedAt);
          setGamesSince(d.gamesSincePlan ?? 0);
          setState("ready");
        } else {
          setState("empty");
        }
      })
      .catch(() => {
        if (!cancelled) setState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  if (state === "loading") return <p className="text-ink-2">Loading…</p>;

  if (state === "error") {
    return (
      <div className="card mx-auto max-w-md py-10 text-center">
        <h2 className="text-xl">Couldn&apos;t load your plan.</h2>
        <p className="mt-2 text-sm text-ink-2">Check your connection and try again.</p>
        <button
          className="btn btn-primary mt-4 text-sm"
          onClick={() => {
            setState("loading");
            setReloadTick((t) => t + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (state === "empty" || !plan) {
    return (
      <div className="card mx-auto max-w-md py-10 text-center">
        <h2 className="text-xl">No plan yet.</h2>
        <p className="mt-2 text-sm text-ink-2">
          <Link href="/dashboard" className="font-medium" style={{ color: "var(--accent)" }}>
            Sync and analyze some games
          </Link>{" "}
          first — the plan is built from your actual mistakes.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-2xl">Your training plan</h1>
        <span className="text-sm text-ink-3">
          {generatedAt ? `generated ${new Date(generatedAt).toLocaleDateString()}` : ""}
        </span>
        <button className="btn ml-auto text-sm" onClick={regenerate} disabled={state !== "ready"}>
          Start a new plan
        </button>
      </div>

      <div className="card">
        <p className="text-sm text-ink-2">
          This plan is a dated commitment: it&apos;s graded only on games you play from here on,
          so it deliberately stays put while you play them.{" "}
          {gamesSince >= 20 ? (
            <b className="text-ink">
              {gamesSince} games in — time to start a new one and reset the targets.
            </b>
          ) : (
            <>
              <b className="text-ink">{gamesSince}</b> analyzed{" "}
              {gamesSince === 1 ? "game" : "games"} since it was made; the{" "}
              <Link href="/report" className="font-medium" style={{ color: "var(--accent)" }}>
                report
              </Link>{" "}
              grades the targets from 10, and a fresh plan is worth it around 20.
            </>
          )}
        </p>
      </div>

      <div className="card">
        <h2 className="text-base">Which time control are you training for?</h2>
        <p className="mt-1 text-sm text-ink-2">
          The plan, its targets, and the progress trend are all measured in this format —
          mixing formats hides real improvement.
        </p>
        <div className="mt-3">
          <TimeClassPicker onChanged={onTimeClassChanged} />
        </div>
      </div>

      {plan.basis?.timeClass &&
        activeTimeClass &&
        plan.basis.timeClass !== activeTimeClass && (
          <div className="card border-l-4" style={{ borderLeftColor: "var(--accent)" }}>
            <p className="text-sm">
              This plan was built from your <b>{plan.basis.timeClass}</b> games, but you&apos;re
              training for <b>{activeTimeClass}</b>.{" "}
              <button
                className="font-medium underline"
                style={{ color: "var(--accent)" }}
                disabled={state === "busy"}
                onClick={regenerate}
              >
                Rebuild it from your {activeTimeClass} games
              </button>
              .
            </p>
          </div>
        )}

      <div className="card">
        <span className="chip">{plan.ratingBand.label}</span>
        {plan.basis && (
          <span className="chip ml-1.5">
            based on your last {plan.basis.windowGames}
            {plan.basis.timeClass ? ` ${plan.basis.timeClass}` : ""} games
          </span>
        )}
        <p className="mt-3 text-sm text-ink-2">{plan.ratingBand.note}</p>
        <p className="mt-3 font-medium">{plan.headline}</p>
      </div>

      <section>
        <h2 className="mb-3 text-lg">Focus areas</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {plan.focusAreas.map((f, i) => (
            <div key={f.key} className="card">
              <div className="mono text-xs text-ink-3">{i + 1}</div>
              <h3 className="mt-1 text-base">{f.title}</h3>
              <p className="mt-2 text-sm text-ink-2">{f.evidence}</p>
              <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-4 text-sm">
                {f.drills.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="card border-l-4" style={{ borderLeftColor: "var(--accent)" }}>
        <h2 className="text-lg">{plan.habitRule.title}</h2>
        <p className="mt-1 font-medium">{plan.habitRule.rule}</p>
        <p className="mt-1 text-sm text-ink-2">{plan.habitRule.why}</p>
      </section>

      <section>
        <h2 className="mb-3 text-lg">The week</h2>
        <div className="flex flex-col gap-2">
          {plan.weeklySchedule.map((d) => (
            <div key={d.day} className="card grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[3rem_11rem_1fr]">
              <span className="mono text-sm font-semibold">{d.day}</span>
              <span className="text-sm font-medium">
                {d.title}
                {d.minutes > 0 && <span className="text-ink-3"> · {d.minutes} min</span>}
              </span>
              <ul className="text-sm text-ink-2">
                {d.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg">Targets</h2>
        <p className="mb-2 text-xs text-ink-3">
          The baseline is frozen at generation time — progress is measured only on games you
          play after this plan was made (see the Report page).
        </p>
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-ink-2">
                <th className="px-4 py-2">Metric</th>
                <th className="px-4 py-2">Baseline</th>
                <th className="px-4 py-2">Goal</th>
              </tr>
            </thead>
            <tbody>
              {plan.targets.map((t) => (
                <tr key={t.metric} className="border-t" style={{ borderColor: "var(--line)" }}>
                  <td className="px-4 py-2 font-medium">{t.metric}</td>
                  <td className="mono px-4 py-2">{t.current}</td>
                  <td className="mono px-4 py-2">{t.goal}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <p className="text-sm text-ink-2">
        Drill the patterns behind your focus areas with curated puzzle sets on the{" "}
        <Link href="/drills" className="font-medium" style={{ color: "var(--accent)" }}>
          Drills page →
        </Link>{" "}
        · Why the plan looks like this: see{" "}
        <Link href="/method" className="font-medium" style={{ color: "var(--accent)" }}>
          the method and its sources →
        </Link>
      </p>
    </div>
  );
}
