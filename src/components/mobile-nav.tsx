"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// Six nav links wrap into three rows on a phone — 174px of header before any
// page content, on a screen where the board needs every pixel. On mobile they
// collapse behind this button instead.
export default function MobileNav({ links }: { links: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  if (!links.length) return null;

  return (
    <div className="relative md:hidden" ref={wrapRef}>
      <button
        type="button"
        // Not just "Menu": Clerk's avatar button next to it is the user menu.
        aria-label="Site menu"
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        className="rounded-lg p-1.5 text-ink-2 hover:bg-surface"
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <nav
          id="mobile-nav-panel"
          className="absolute right-0 top-full z-50 mt-1 flex min-w-44 flex-col rounded-xl border p-1.5 text-sm font-medium"
          style={{
            background: "var(--surface)",
            borderColor: "var(--line)",
            // Deeper than --shadow: this floats over the board, so it has to
            // read as a layer above it rather than part of the page.
            boxShadow: "0 8px 24px rgba(38, 34, 27, 0.22)",
          }}
        >
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              // Closing on click rather than on a pathname effect: tapping a
              // link is the only way to navigate from here.
              onClick={() => setOpen(false)}
              className="rounded-lg px-3 py-2 hover:bg-surface"
              style={pathname === l.href ? { color: "var(--accent)" } : undefined}
              aria-current={pathname === l.href ? "page" : undefined}
            >
              {l.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
