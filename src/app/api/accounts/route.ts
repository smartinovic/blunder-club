import { and, eq, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { games, linkedAccounts } from "@/lib/schema";
import { fetchProfile } from "@/lib/platforms";
import { requireUser } from "@/lib/auth";
import { rateLimit, tooManyRequests } from "@/lib/rate-limit";
import type { Platform } from "@/lib/types";

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  const accounts = await db
    .select()
    .from(linkedAccounts)
    .where(eq(linkedAccounts.userId, userId));
  return Response.json({ accounts });
}

export async function POST(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const body = await req.json();
  const platform = body.platform as Platform;
  const username = String(body.username ?? "").trim();
  if (!["chesscom", "lichess"].includes(platform) || !/^[\w.-]{2,40}$/.test(username)) {
    return Response.json({ error: "Invalid platform or username" }, { status: 400 });
  }

  // Linking hits the platform's profile API; unvalidated usernames would
  // otherwise let someone probe it through us.
  const limit = await rateLimit(userId, "link", 20, 600);
  if (!limit.ok) {
    return tooManyRequests(limit, "Too many link attempts — wait a moment and try again.");
  }

  const profile = await fetchProfile(platform, username);
  if (!profile) {
    return Response.json(
      { error: `User "${username}" not found on ${platform === "chesscom" ? "chess.com" : "lichess"}` },
      { status: 404 },
    );
  }

  const [previous] = await db
    .select()
    .from(linkedAccounts)
    .where(and(eq(linkedAccounts.userId, userId), eq(linkedAccounts.platform, platform)));
  const switchedAccount =
    !!previous && previous.username.toLowerCase() !== profile.username.toLowerCase();

  const [account] = await db
    .insert(linkedAccounts)
    .values({ userId, platform, username: profile.username, ratings: profile.ratings })
    .onConflictDoUpdate({
      target: [linkedAccounts.userId, linkedAccounts.platform],
      set: {
        username: profile.username,
        ratings: profile.ratings,
        // A different player has a different history: the watermark and any
        // open backfill gap belong to the previous account.
        lastSyncedAt: switchedAccount ? null : previous?.lastSyncedAt ?? null,
        backfillSince: switchedAccount ? null : previous?.backfillSince ?? null,
        backfillUntil: switchedAccount ? null : previous?.backfillUntil ?? null,
      },
    })
    .returning();

  // Games imported under another username must leave the profile, or two
  // players' histories get averaged into one diagnosis. They are archived,
  // not deleted: still exportable, and restored if that username is relinked.
  let archived = 0;
  let restored = 0;
  if (switchedAccount) {
    const archivedRows = await db
      .update(games)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(games.userId, userId),
          eq(games.platform, platform),
          isNull(games.archivedAt),
          // Legacy rows predate per-game usernames; they belong to whoever was
          // linked before, which is exactly who is being replaced.
          or(isNull(games.username), ne(sql`lower(${games.username})`, profile.username.toLowerCase())),
        ),
      )
      .returning({ id: games.id });
    archived = archivedRows.length;
  }
  const restoredRows = await db
    .update(games)
    .set({ archivedAt: null })
    .where(
      and(
        eq(games.userId, userId),
        eq(games.platform, platform),
        isNotNull(games.archivedAt),
        eq(sql`lower(${games.username})`, profile.username.toLowerCase()),
      ),
    )
    .returning({ id: games.id });
  restored = restoredRows.length;

  return Response.json({ account, archived, restored });
}

export async function DELETE(req: Request) {
  const { userId, error } = await requireUser();
  if (error) return error;
  const { platform } = await req.json();
  await db
    .delete(linkedAccounts)
    .where(and(eq(linkedAccounts.userId, userId), eq(linkedAccounts.platform, platform)));
  return Response.json({ ok: true });
}
