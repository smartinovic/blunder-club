"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SEVERITY_LABELS, TAG_LABELS } from "@/lib/types";
import type { ProfileAggregates } from "@/lib/plan";
import type { Progress } from "@/lib/progress";

function Bars({ rows, total }: { rows: [string, number][]; total: number }) {
  const max = rows[0]?.[1] ?? 1;
  return (
    <div className="flex flex-col gap-2">
      {rows.map(([label, v]) => (
        <div
          key={label}
          className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-sm"
          title={`${label}: ${v} of ${total} blunders (${total ? Math.round((100 * v) / total) : 0}%)`}
        >
          <span className="truncate font-medium">{label}</span>
          <span className="flex h-4 items-center">
            <span className="bar-fill" style={{ width: `${Math.max(2, (100 * v) / max)}%` }} />
          </span>
          <span className="mono text-right text-ink-2">{v}</span>
        </div>
      ))}
    </div>
  );
}

function pctStr(right: number, total: number): string {
  return total ? `${Math.round((100 * right) / total)}%` : "—";
}

export default function ReportPage() {
  const [agg, setAgg] = useState<ProfileAggregates | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/report")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (!cancelled) setAgg(d);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    fetch("/api/progress")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d) => {
        if (!cancelled) setProgress(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  if (error) {
    return (
      <div className="card mx-auto max-w-md py-10 text-center">
        <h2 className="text-xl">Couldn&apos;t load the report.</h2>
        <p className="mt-2 text-sm text-ink-2">Check your connection and try again.</p>
        <button
          className="btn btn-primary mt-4 text-sm"
          onClick={() => {
            setError(false);
            setAgg(null);
            setReloadTick((t) => t + 1);
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  if (!agg) return <p className="text-ink-2">Loading…</p>;

  if (agg.blunderCount === 0) {
    return (
      <div className="card mx-auto max-w-md py-10 text-center">
        <h2 className="text-xl">Nothing to report yet.</h2>
        <p className="mt-2 text-sm text-ink-2">
          <Link href="/dashboard" className="font-medium" style={{ color: "var(--accent)" }}>
            Sync and analyze your games
          </Link>{" "}
          to see where they go wrong.
        </p>
      </div>
    );
  }

  const n = agg.blunderCount;
  const sortDesc = (o: Record<string, number>) =>
    Object.entries(o).sort((a, b) => b[1] - a[1]) as [string, number][];
  const tags = sortDesc(agg.tagCounts).filter(([k]) => k !== "opening");
  const rushed = (agg.tagCounts["snap_move"] ?? 0) + (agg.tagCounts["time_pressure"] ?? 0);
  const timeClasses = Object.entries(agg.byTimeClass ?? {}).sort(
    (a, b) => b[1].games - a[1].games,
  );

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl">Report</h1>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [String(n), "Blunders"],
          [String(agg.gamesAnalyzed), "Games analyzed"],
          [agg.blundersPerGame.toFixed(1), "Per game"],
          [`${Math.round((100 * Math.min(rushed, n)) / n)}%`, "Rushed or low clock"],
        ].map(([v, k]) => (
          <div key={k} className="card">
            <div className="tile-value">{v}</div>
            <div className="tile-label">{k}</div>
          </div>
        ))}
      </div>

      {timeClasses.length > 1 && (
        <section className="card">
          <h2 className="mb-2 text-lg">By time control</h2>
          <p className="mb-3 text-xs text-ink-3">
            Different formats have different mistake rates — trends and plan targets track your
            main one ({agg.primaryTimeClass ?? "?"}) so formats don&apos;t get mixed.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {timeClasses.map(([k, v]) => (
              <span key={k} className="chip">
                {k}: {v.blunders} blunders in {v.games} games (
                {v.games ? (Math.round((10 * v.blunders) / v.games) / 10).toFixed(1) : "0"}/game)
              </span>
            ))}
          </div>
        </section>
      )}

      {progress && (
        <section className="card">
          <h2 className="mb-3 text-lg">Progress</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              [String(progress.deck.dueToday + progress.deck.unseen), "In today's deck"],
              [String(progress.deck.retired), "Puzzles retired"],
              [pctStr(progress.accuracy.last7d.right, progress.accuracy.last7d.total), "Deck accuracy · 7d"],
              [
                progress.accuracy.allTime.total ? String(progress.accuracy.allTime.total) : "0",
                "Attempts all time",
              ],
            ].map(([v, k]) => (
              <div key={k}>
                <div className="tile-value">{v}</div>
                <div className="tile-label">{k}</div>
              </div>
            ))}
          </div>
          {(progress.accuracy.firstTry.total > 0 || progress.accuracy.review.total > 0) && (
            <p className="mono mt-3 text-xs text-ink-2">
              first sight {pctStr(progress.accuracy.firstTry.right, progress.accuracy.firstTry.total)}{" "}
              ({progress.accuracy.firstTry.total}) · scheduled reviews{" "}
              {pctStr(progress.accuracy.review.right, progress.accuracy.review.total)} (
              {progress.accuracy.review.total}) — reveals don&apos;t count as attempts
            </p>
          )}

          {progress.buckets.length >= 2 && (
            <>
              <h3 className="mt-5 text-sm font-semibold">
                Blunders per game, {progress.buckets[0].games}-game stretches
                {progress.bucketTimeClass ? ` (${progress.bucketTimeClass} only)` : ""} — lower is
                better
              </h3>
              <div className="mt-2 flex flex-col gap-2">
                {progress.buckets.map((b, i) => {
                  const max = Math.max(...progress.buckets.map((x) => x.blundersPerGame), 0.1);
                  return (
                    <div
                      key={i}
                      className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm"
                      title={`${b.games} games ending ${b.label}: ${b.blundersPerGame} blunders/game, ${b.snapPct}% snap moves, ${b.giveawayPct}% giveaways`}
                    >
                      <span className="mono text-xs text-ink-2">→ {b.label}</span>
                      <span className="flex h-4 items-center">
                        <span
                          className="bar-fill"
                          style={{ width: `${Math.max(2, (100 * b.blundersPerGame) / max)}%` }}
                        />
                      </span>
                      <span className="mono text-right text-ink-2">{b.blundersPerGame}</span>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {progress.targets.length > 0 && (
            <>
              <h3 className="mt-5 text-sm font-semibold">Plan targets</h3>
              <p className="mt-1 text-xs text-ink-3">
                Measured only on games played after the plan was generated
                {progress.planGeneratedAt
                  ? ` (${new Date(progress.planGeneratedAt).toLocaleDateString()})`
                  : ""}
                .
              </p>
              <div className="mt-2 flex flex-col gap-1.5">
                {progress.targets.map((t) => (
                  <div key={t.metric} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className={`chip ${t.pending ? "" : t.onTrack ? "" : "chip-adv"}`}>
                      {t.pending
                        ? t.gamesSince < 10
                          ? `${t.gamesSince}/10 games played`
                          : "not enough blunders yet"
                        : t.onTrack
                          ? "✓ on track"
                          : "keep going"}
                    </span>
                    <span className="min-w-0 break-words font-medium">{t.metric}</span>
                    <span className="mono text-ink-2">
                      {t.baseline} → {t.now} · goal {t.goal}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <section className="card">
        <h2 className="mb-3 text-lg">What kind of mistakes</h2>
        <Bars rows={tags.map(([k, v]) => [TAG_LABELS[k] ?? k, v] as [string, number])} total={n} />
        <p className="mt-3 text-xs text-ink-3">
          Counts overlap: one blunder can be both a hung piece and a snap move.
        </p>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 text-lg">Where in the game</h2>
          <Bars rows={sortDesc(agg.phaseCounts)} total={n} />
        </section>
        <section className="card">
          <h2 className="mb-3 text-lg">How bad they were</h2>
          <p className="flex flex-wrap gap-1.5">
            {sortDesc(agg.severityCounts).map(([k, v]) => (
              <span
                key={k}
                className={`chip ${k === "losing" ? "chip-losing" : k === "advantage_lost" ? "chip-adv" : ""}`}
              >
                {SEVERITY_LABELS[k] ?? k} · {v} ({Math.round((100 * v) / n)}%)
              </span>
            ))}
          </p>
        </section>
      </div>

      {agg.openingClusters.length > 0 && (
        <section className="card">
          <h2 className="mb-3 text-lg">Openings where you blunder most often</h2>
          <p className="mb-3 text-xs text-ink-3">
            Ranked by blunders per game ({agg.primaryTimeClass ?? "all"} games, 3+ games per
            opening) — not by raw count, which would just crown the opening you play most.
          </p>
          <div className="flex flex-col gap-2">
            {agg.openingClusters.map((o) => {
              const max = Math.max(...agg.openingClusters.map((x) => x.perGame), 0.1);
              return (
                <div
                  key={o.opening}
                  className="grid grid-cols-[10rem_1fr_7rem] items-center gap-3 text-sm"
                  title={`${o.opening}: ${o.count} blunders in ${o.games} games`}
                >
                  <span className="truncate font-medium">{o.opening}</span>
                  <span className="flex h-4 items-center">
                    <span
                      className="bar-fill"
                      style={{ width: `${Math.max(2, (100 * o.perGame) / max)}%` }}
                    />
                  </span>
                  <span className="mono text-right text-xs text-ink-2">
                    {o.perGame.toFixed(1)}/game · {o.games}g
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
