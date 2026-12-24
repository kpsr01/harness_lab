import { NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient, getWorkerToken } from "@/lib/worker/convex-client";
import { boundedJson, isSameOrigin } from "@/lib/security/operator-session";
import { requireRunner } from "@/lib/security/guest-session";
import { buildComparisonDebrief, validateAiDebrief, type ComparisonDebrief } from "@/lib/analysis/comparison-debrief";
import { debriefProviderConfigured, generateAiDebrief } from "@/lib/analysis/generate-debrief";

export const dynamic = "force-dynamic";
export const maxDuration = 30;
const json = (data: object, status = 200) => NextResponse.json(data, {status, headers: {"Cache-Control": "no-store"}});
function cached(row: {status: string; requestedAt: number; resultJson?: string} | null, report: ComparisonDebrief) {
  if (!row) return {mode: "deterministic", status: debriefProviderConfigured() ? "available" : "unconfigured"};
  if (row.status === "ready" && row.resultJson) {
    try {
      const analysis = validateAiDebrief(JSON.parse(row.resultJson), report);
      if (analysis) return {mode: "ai", status: "ready", analysis};
    } catch {}
  }
  if (row.status === "pending" && Date.now() - row.requestedAt < 35_000) return {mode: "deterministic", status: "pending"};
  // Failed/stale claims intentionally are not retried and cannot spend twice.
  return {mode: "deterministic", status: "unavailable"};
}

export async function POST(request: Request, context: {params: Promise<{id: string}>}) {
  if (!isSameOrigin(request)) return json({error: "Cross-origin request not allowed."}, 403);
  let body: {mode?: string; readToken?: string};
  try {
    const input = await boundedJson(request, 2048);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error();
    body = input as typeof body;
    if (!["cached", "generate"].includes(body.mode ?? "") || (body.readToken !== undefined && (typeof body.readToken !== "string" || body.readToken.length > 128))) throw new Error();
  } catch { return json({error: "Invalid debrief request."}, 400); }
  if (body.mode === "generate") {
    const denied = requireRunner(request);
    if (denied) return denied;
  }
  const {id} = await context.params;
  if (id.length > 128 || !/^[A-Za-z0-9_-]+$/.test(id)) return json({error: "Invalid experiment id."}, 400);
  try {
    const client = createWorkerConvexClient();
    const experimentId = id as Id<"experiments">;
    const state = await client.query(api.experiments.getExperimentLiveState, {experimentId, ...(body.readToken ? {readToken: body.readToken} : {})});
    if (!state) return json({error: "Experiment unavailable."}, 404);
    const report = buildComparisonDebrief(state);
    if (!report) return json({error: "Experiment is not finished."}, 409);
    const existing = await client.query(api.debrief.get, {experimentId, workerToken: getWorkerToken()});
    if (existing || body.mode === "cached") return json(cached(existing, report));
    if (!debriefProviderConfigured()) return json({mode: "deterministic", status: "unconfigured"});
    const claim = await client.mutation(api.debrief.claim, {experimentId});
    if (!claim.claimed) {
      const row = await client.query(api.debrief.get, {experimentId, workerToken: getWorkerToken()});
      return json(cached(row, report));
    }
    // Never schedule or retry another paid call for this experiment, including
    // model errors and worker interruption. Only this claimed request may call.
    let analysis = null;
    try { analysis = await generateAiDebrief(report); } catch {}
    await client.mutation(api.debrief.finish, {experimentId, ...(analysis ? {resultJson: JSON.stringify(analysis)} : {})});
    return json(analysis ? {mode: "ai", status: "ready", analysis} : {mode: "deterministic", status: "unavailable"});
  } catch { return json({mode: "deterministic", status: "unavailable"}); }
}
