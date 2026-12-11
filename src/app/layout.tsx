import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Literata } from "next/font/google";
import { ClerkProvider, SignInButton, UserButton } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import ErrorReporting from "@/components/error-reporting";
import MobileNav from "@/components/mobile-nav";
import "./globals.css";

const literata = Literata({ subsets: ["latin"], weight: ["500", "700"], variable: "--font-literata" });
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-sans" });
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono" });

const NAV_LINKS = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/train", label: "Train" },
  { href: "/drills", label: "Drills" },
  { href: "/fundamentals", label: "Fundamentals" },
  { href: "/openings", label: "Openings" },
  { href: "/plan", label: "Plan" },
  { href: "/report", label: "Report" },
];

export const metadata: Metadata = {
  title: "Blunder Club",
  description:
    "Import your chess.com and lichess games, find every blunder with Stockfish, and train on your own mistakes.",
};

/**
 * Signed-in state for the header, resolved on the server so the nav is in the
 * HTML (no flash of a signed-out header).
 *
 * `auth()` throws when Clerk's middleware did not run for the request, which
 * happens for paths the proxy matcher skips — static assets. A request for a
 * *missing* one of those (a stale cached asset URL) still renders the 404
 * page through this layout, and an uncaught throw there turns a plain 404
 * into a 500. Those requests are unauthenticated by definition, so treat the
 * absent context as signed out and let the 404 render.
 */
async function signedInUserId(): Promise<string | null> {
  try {
    return (await auth()).userId;
  } catch {
    return null;
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const userId = await signedInUserId();
  return (
    <ClerkProvider>
      <html lang="en" className={`${literata.variable} ${plexSans.variable} ${plexMono.variable}`}>
        <body>
          <ErrorReporting />
          <header className="mx-auto flex max-w-5xl flex-wrap items-baseline gap-x-5 gap-y-2 px-6 pt-5 xl:max-w-6xl 2xl:max-w-7xl">
            <Link href="/" className="text-xl font-bold md:text-2xl" style={{ fontFamily: "var(--font-literata), Georgia, serif" }}>
              Blunder Club
            </Link>
            <nav className="hidden min-w-0 flex-wrap items-center gap-1 text-sm font-medium text-ink-2 md:flex">
              {userId &&
                NAV_LINKS.map((l) => (
                  <Link key={l.href} className="rounded-lg px-3 py-1.5 hover:bg-surface" href={l.href}>
                    {l.label}
                  </Link>
                ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              {!userId ? (
                <SignInButton mode="modal">
                  <button className="btn btn-primary text-sm">Sign in</button>
                </SignInButton>
              ) : (
                <>
                  <Link
                    href="/settings"
                    aria-label="Settings"
                    title="Settings"
                    className="rounded-lg p-1.5 text-ink-2 hover:bg-surface"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <circle cx="12" cy="12" r="3" />
                      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                  </Link>
                  <UserButton />
                  <MobileNav links={NAV_LINKS} />
                </>
              )}
            </div>
          </header>
          <main className="mx-auto max-w-5xl px-6 py-5 md:py-8 xl:max-w-6xl 2xl:max-w-7xl">{children}</main>
          <footer className="mx-auto max-w-5xl px-6 pb-8 text-xs text-ink-3 xl:max-w-6xl 2xl:max-w-7xl">
            Engine: Stockfish (GPL v3) ·{" "}
            <Link href="/credits" className="underline">
              Credits and licences
            </Link>{" "}
            ·{" "}
            <Link href="/privacy" className="underline">
              Privacy
            </Link>{" "}
            ·{" "}
            <a href="https://github.com/smartinovic/blunder-club" className="underline">
              Source
            </a>
          </footer>
        </body>
      </html>
    </ClerkProvider>
  );
}
