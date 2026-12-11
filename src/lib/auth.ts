import { auth } from "@clerk/nextjs/server";

/** Returns the Clerk user id or a 401 Response to return directly. */
export async function requireUser(): Promise<
  { userId: string; error: null } | { userId: null; error: Response }
> {
  const { userId } = await auth();
  if (!userId) {
    return {
      userId: null,
      error: Response.json({ error: "Unauthorized" }, { status: 401 }),
    };
  }
  return { userId, error: null };
}
