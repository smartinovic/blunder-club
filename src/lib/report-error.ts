"use client";

// Client-side failures never reach the server logs on their own. A Stockfish
// worker that won't start, a save that never lands, an unhandled rejection
// mid-run — all of it used to be visible only to whoever happened to have the
// console open. This ships them to /api/errors so Settings can show them.

export type ClientErrorKind = "engine" | "analysis" | "save" | "fetch" | "unhandled";

// The same broken thing usually breaks many times in a row; report the first
// few and stop, so the log stays readable and the endpoint stays cheap.
const MAX_PER_KIND_PER_SESSION = 5;
const sent = new Map<string, number>();

export function reportError(
  kind: ClientErrorKind,
  message: string,
  context?: Record<string, unknown>,
): void {
  try {
    const seen = sent.get(kind) ?? 0;
    if (seen >= MAX_PER_KIND_PER_SESSION) return;
    sent.set(kind, seen + 1);

    const body = JSON.stringify({ kind, message: String(message).slice(0, 500), context });
    // keepalive so a report survives the navigation that often causes it.
    void fetch("/api/errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Reporting must never be the thing that breaks the page.
  }
}

let installed = false;

/** Catch what nothing else caught. Safe to call more than once. */
export function installGlobalErrorReporting(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (e) => {
    reportError("unhandled", e.message || "window error", {
      source: e.filename,
      line: e.lineno,
      path: location.pathname,
    });
  });

  window.addEventListener("unhandledrejection", (e) => {
    const reason = e.reason;
    reportError("unhandled", reason instanceof Error ? reason.message : String(reason), {
      path: location.pathname,
    });
  });
}
