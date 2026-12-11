export const metadata = { title: "Privacy — Blunder Club" };

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl">Privacy</h1>
      <p className="mt-3 text-ink-2">
        Blunder Club stores as little as it can, and everything it stores about your chess is
        yours to export or delete at any time from the dashboard.
      </p>

      <div className="mt-6 flex flex-col gap-4">
        <div className="card">
          <h2 className="text-lg">What is stored</h2>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-sm text-ink-2">
            <li>
              Your sign-in identity (email) is handled by Clerk, our authentication provider —
              the app database only stores an opaque user id.
            </li>
            <li>
              The chess.com / lichess usernames you link, and the public ratings on those
              profiles.
            </li>
            <li>
              Your imported games — the same public PGNs anyone can fetch from the platform
              APIs — plus the blunders the engine finds in them.
            </li>
            <li>
              Your training history: deck attempts, review schedule, drill, fundamentals and
              opening progress, preferences, and generated plans.
            </li>
            <li>
              Error reports from your browser when something in the app fails: the message, the
              page, and your browser&apos;s user-agent. Only the latest 200 are kept, and you can
              see and clear them under Settings → Recent problems.
            </li>
            <li>
              One rate-limit counter per action (your user id, a count, and when the current
              window started), so a runaway client can&apos;t get the app throttled by chess.com or
              lichess.
            </li>
          </ul>
        </div>

        <div className="card">
          <h2 className="text-lg">What is not stored</h2>
          <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-4 text-sm text-ink-2">
            <li>
              No chess.com or lichess passwords and no access to those accounts — only their
              public data is read.
            </li>
            <li>
              Engine analysis runs in your own browser; positions are not sent to any analysis
              service.
            </li>
            <li>No ad trackers and no sale of data.</li>
          </ul>
        </div>

        <div className="card">
          <h2 className="text-lg">Export and deletion</h2>
          <p className="mt-2 text-sm text-ink-2">
            The dashboard&apos;s &quot;Your data&quot; section can export everything as JSON or
            permanently delete it in one action. Deletion removes games, blunders, training
            history, drills, fundamentals and opening progress, preferences, plans, error
            reports, and linked accounts. Only the rate-limit counters stay, so deleting and
            relinking can&apos;t reset the limits. Deleting your data does not delete your sign-in:
            to remove that too, delete your data here first, then delete your account in the
            account settings (managed by Clerk). Deleting only the sign-in leaves the data behind.
          </p>
        </div>
      </div>
    </div>
  );
}
