import { NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient } from "@/lib/worker/convex-client";
import { cancelRunningExperiment } from "@/lib/worker/state";
import { requireOperator } from "@/lib/security/operator-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = requireOperator(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const convex = createWorkerConvexClient();
    const cancelled = await convex.mutation(api.experiments.requestCancellation, { experimentId: id as Id<"experiments"> });
    if (cancelled) cancelRunningExperiment(id);
    return NextResponse.json({ experimentId: id, cancelled });
  } catch {
    return NextResponse.json({ error: "Could not request cancellation." }, { status: 400 });
  }
}
