import { requireUser } from "@/lib/auth";
import { computeProgress } from "@/lib/progress";

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  return Response.json(await computeProgress(userId));
}
