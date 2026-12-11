import { requireUser } from "@/lib/auth";
import { computeAggregates } from "@/lib/aggregates";

export async function GET() {
  const { userId, error } = await requireUser();
  if (error) return error;
  return Response.json(await computeAggregates(userId));
}
