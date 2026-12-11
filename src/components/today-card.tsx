"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Today = {
  today: string;
  deckDue: number;
  deckNew: number;
  fundamentalsDue: number;
  openingsDue: number;
  streak: number;
  lastTrainedAt: string | null;
};

/**
 * The reason to come back tomorrow. Everything else on the dashboard is about
 * importing and analyzing — work that ends. This is the part that renews, so
 * it goes first and names one concrete next action.
 */
export default function TodayCard() {
  const [data, setData] = useState<Today | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "UTC";
    void Promise.resolve().then(() =>
      fetch(`/api/today?tz=${encodeURIComponent(tz)}`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((d) => {
          if (!cancelled) setData(d);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        }),
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed || !data) return null; // silent: the dashboard still works without it

  const { deckDue, deckNew, fundamentalsDue, openingsDue, streak } = data;
  const trainCount = deckDue + deckNew;
  const nothingToDo = trainCount === 0 && fundamentalsDue === 0 && openingsDue === 0;

  return (
    <div className="card border-l-4" style={{ borderLeftColor: "var(--accent)" }}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-lg">Today</h2>
        {streak > 0 && (
          <span className="chip" title="Consecutive days you've trained">
            {streak}-day streak
          </span>
        )}
      </div>

      {nothingToDo ? (
        <p className="mt-2 text-sm text-ink-2">
          Nothing due. Analyze more games below, or play — new blunders become tomorrow&apos;s deck.
        </p>
      ) : (
        <>
          <p className="mt-2 text-sm text-ink-2">
            {deckDue > 0 && (
              <>
                <b className="text-ink">{deckDue}</b> {deckDue === 1 ? "review is" : "reviews are"} due
                {deckNew > 0 ? ", " : ". "}
              </>
            )}
            {deckNew > 0 && (
              <>
                <b className="text-ink">{deckNew}</b> of your blunders have never been trained.{" "}
              </>
            )}
            {fundamentalsDue > 0 && (
              <>
                <b className="text-ink">{fundamentalsDue}</b>{" "}
                {fundamentalsDue === 1 ? "fundamental needs" : "fundamentals need"} re-verifying.{" "}
              </>
            )}
            {openingsDue > 0 && (
              <>
                <b className="text-ink">{openingsDue}</b> opening{" "}
                {openingsDue === 1 ? "line is" : "lines are"} due for recall.
              </>
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {trainCount > 0 && (
              <Link className="btn btn-primary text-sm" href="/train">
                Train {Math.min(trainCount, 30)} position{Math.min(trainCount, 30) === 1 ? "" : "s"} →
              </Link>
            )}
            {fundamentalsDue > 0 && (
              <Link className="btn text-sm" href="/fundamentals">
                Re-verify {fundamentalsDue} fundamental{fundamentalsDue === 1 ? "" : "s"} →
              </Link>
            )}
            {openingsDue > 0 && (
              <Link className="btn text-sm" href="/openings">
                Recall {openingsDue} opening line{openingsDue === 1 ? "" : "s"} →
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}
