import type { Id } from "../../../convex/_generated/dataModel";
import type { EvaluationResult } from "@/lib/types/harness";
import { hasCompleteGrade } from "@/lib/grader/validity";

const SUPPORTED_DEMO_TASKS = new Set([
  "react-kanban-bugfix", "firecrawl-buildbreak-spec", "react-kanban-memory-followup",
]);

interface ReplayCandidate {
  taskSlug: string;
  runMode: string;
  status: string;
  baselineRun?: {status: string; evaluation?: EvaluationResult} | null;
  challengerRun?: {status: string; evaluation?: EvaluationResult} | null;
}

export function selectAuthenticReplay<T extends ReplayCandidate>(recent: T[]): T | undefined {
  const eligible = recent.filter((record) =>
    record.runMode === "live" &&
    record.status === "completed" &&
    SUPPORTED_DEMO_TASKS.has(record.taskSlug) &&
    record.baselineRun?.status === "completed" &&
    record.challengerRun?.status === "completed" &&
    hasCompleteGrade(record.baselineRun?.evaluation) &&
    hasCompleteGrade(record.challengerRun?.evaluation) &&
    record.baselineRun.evaluation.evaluatorVersion === record.challengerRun.evaluation.evaluatorVersion &&
    record.baselineRun.evaluation.totalChecks === record.challengerRun.evaluation.totalChecks
  );
  // Prefer an actual Firecrawl trace, then Kanban, then a memory run.
  return eligible.find((r) => r.taskSlug === "firecrawl-buildbreak-spec") ??
    eligible.find((r) => r.taskSlug === "react-kanban-bugfix") ?? eligible[0];
}

/** Replay is a view of a previously completed live run, never a new synthetic
 * experiment. Recorded source metrics, grades and timestamps remain unchanged.
 * Public replay must only use records exposed by the public read query. */
export async function launchRecordedReplayExperiment(): Promise<{
  experimentId: Id<"experiments">;
  replayPromise: Promise<void>;
}> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
  const [{ConvexHttpClient}, {api}] = await Promise.all([import("convex/browser"), import("../../../convex/_generated/api")]);
  const convex = new ConvexHttpClient(url);
  const recent = await convex.query(api.experiments.listRecentExperiments, { limit: 50 });
  const preferred = selectAuthenticReplay(recent);
  if (!preferred) {
    throw new Error("No completed, graded live experiment has been published yet. Run a real challenge first.");
  }
  return { experimentId: preferred._id, replayPromise: Promise.resolve() };
}
