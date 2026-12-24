import { NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient } from "@/lib/worker/convex-client";
import { cancelRunningExperiment } from "@/lib/worker/state";
import { boundedJson, isOperatorAuthenticated } from "@/lib/security/operator-session";
import { guestOwnerId, requireRunner } from "@/lib/security/guest-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const denied = requireRunner(request);
  if (denied) return denied;
  const { id } = await context.params;
  try {
    const convex = createWorkerConvexClient();
    const operator = isOperatorAuthenticated(request);
    const owner = operator ? undefined : guestOwnerId(request) ?? undefined;
    // Identity is established by the signed visitor cookie, not a public read token.
    if (request.body) await boundedJson(request, 2048);
    const cancelled = await convex.mutation(api.experiments.requestCancellation, { experimentId: id as Id<"experiments">, operator, guestOwnerId:owner });
    if (cancelled) cancelRunningExperiment(id);
    return cancelled ? NextResponse.json({ experimentId: id, cancelled }) : NextResponse.json({error:"This run has ended or is not owned by this visitor."}, {status:409});
  } catch {
    return NextResponse.json({ error: "Could not request cancellation." }, { status: 400 });
  }
}
