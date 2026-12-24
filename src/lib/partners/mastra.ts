import { hasCompleteGrade } from "@/lib/grader/validity";
import type {
  ConfigDiffItem,
  EvaluationResult,
  RunMetrics,
  SandboxBackend,
} from "@/lib/types/harness";

/**
 * Mastra orchestrator for Harness Lab experiments.
 * Runs OUTSIDE the Pi agent loop: handles experiment preflight validation,
 * paired dispatch coordination, and post-run comparative synthesis.
 */

export interface OrchestratedComparisonSummary {
  orchestrator: "mastra";
  winner: "baseline" | "challenger" | "tie" | "ungraded";
  headline: string;
  caveat: string;
  deltas: {
    scoreDelta: number | null;
    elapsedMsDelta: number;
    toolCallsDelta: number;
    modelCallsDelta: number;
    costUsdDelta: number | null;
  };
}

export function buildPreflightPlan(params: {
  taskSlug: string;
  sandboxBackend: SandboxBackend;
  changedVariables: ConfigDiffItem[];
}): {
  orchestrator: "mastra";
  stages: string[];
  multiVariableWarning: boolean;
  note: string;
} {
  const multiVariableWarning = params.changedVariables.length > 1;
  const stages = [
    `preflight:snapshot(${params.taskSlug})`,
    `provision:parallel(${params.sandboxBackend} × 2)`,
    "execute:pi-core(baseline || challenger)",
    "grade:independent-hidden-suite",
    "synthesize:comparison-delta",
  ];
  const note = multiVariableWarning
    ? `Mastra preflight: ${params.changedVariables.length} variables differ between baseline and challenger; treat attribution as multi-variable.`
    : params.changedVariables.length === 1
      ? `Mastra preflight: clean single-variable A/B test isolating "${params.changedVariables[0].field}".`
      : "Mastra preflight: identical configurations (control / variance check).";

  return {
    orchestrator: "mastra",
    stages,
    multiVariableWarning,
    note,
  };
}

export function synthesizeExperimentComparison(params: {
  baselineMetrics: RunMetrics;
  challengerMetrics: RunMetrics;
  baselineEval?: EvaluationResult;
  challengerEval?: EvaluationResult;
  multiVariableWarning: boolean;
  baselineFailed?: boolean;
  challengerFailed?: boolean;
}): OrchestratedComparisonSummary {
  const comparable = hasCompleteGrade(params.baselineEval) && hasCompleteGrade(params.challengerEval) &&
    !params.baselineFailed && !params.challengerFailed &&
    params.baselineEval?.evaluatorVersion === params.challengerEval?.evaluatorVersion &&
    params.baselineEval?.totalChecks === params.challengerEval?.totalChecks;
  const baseScore = params.baselineEval?.score ?? null;
  const chalScore = params.challengerEval?.score ?? null;
  const scoreDelta = comparable && baseScore !== null && chalScore !== null
    ? Number((chalScore - baseScore).toFixed(2)) : null;
  const elapsedMsDelta =
    params.challengerMetrics.elapsedMs - params.baselineMetrics.elapsedMs;
  const toolCallsDelta =
    params.challengerMetrics.toolCalls - params.baselineMetrics.toolCalls;
  const modelCallsDelta =
    params.challengerMetrics.modelCalls - params.baselineMetrics.modelCalls;
  const costUsdDelta =
    params.baselineMetrics.estimatedCostUsd !== null &&
    params.challengerMetrics.estimatedCostUsd !== null
      ? Number(
          (
            params.challengerMetrics.estimatedCostUsd -
            params.baselineMetrics.estimatedCostUsd
          ).toFixed(4),
        )
      : null;

  let winner: OrchestratedComparisonSummary["winner"] = "tie";
  if (scoreDelta === null) {
    winner = "ungraded";
  } else if (scoreDelta > 0) {
    winner = "challenger";
  } else if (scoreDelta < 0) {
    winner = "baseline";
  } else if (elapsedMsDelta < -500) {
    winner = "challenger";
  } else if (elapsedMsDelta > 500) {
    winner = "baseline";
  }

  const headline =
    scoreDelta === null
      ? params.baselineFailed || params.challengerFailed
        ? "One or both runs failed; no verified correctness winner."
        : "Ungraded or incomplete comparison; no verified correctness winner."
      : scoreDelta > 0
      ? `Challenger led by +${Math.round(scoreDelta * 100)}% verified score (${elapsedMsDelta <= 0 ? `${Math.abs(elapsedMsDelta)}ms faster` : `${elapsedMsDelta}ms slower`}).`
      : scoreDelta < 0
        ? `Baseline outperformed Challenger by +${Math.round(Math.abs(scoreDelta) * 100)}% verified score.`
        : winner === "challenger"
          ? `Tied on verified score (${Math.round((chalScore ?? 0) * 100)}%); Challenger finished ${Math.abs(elapsedMsDelta)}ms faster.`
          : winner === "baseline"
            ? `Tied on verified score (${Math.round((baseScore ?? 0) * 100)}%); Baseline finished ${Math.abs(elapsedMsDelta)}ms faster.`
            : `Baseline and Challenger tied on verified correctness (${Math.round((baseScore ?? 0) * 100)}%).`;

  const caveat = params.multiVariableWarning
    ? "Single-run observation with multiple changed variables; run repeated trials isolating one variable before drawing causal conclusions."
    : "Single-run observation; do not claim statistical significance from N=1.";

  return {
    orchestrator: "mastra",
    winner,
    headline,
    caveat,
    deltas: {
      scoreDelta,
      elapsedMsDelta,
      toolCallsDelta,
      modelCallsDelta,
      costUsdDelta,
    },
  };
}

// Mastra workflow execution intentionally stays outside the coding agent. Convex
// is authoritative for leases, cancellation and persisted events. These
// callbacks run exactly once in a local workflow run (no automatic retries).
export interface RaceLaneResult {
  metrics: RunMetrics;
  evaluation?: EvaluationResult;
  failed: boolean;
}
export interface PairedRaceResult {
  baseResult: RaceLaneResult;
  chalResult: RaceLaneResult;
  synthesis: OrchestratedComparisonSummary;
}

export async function executeMastraPairedRace(params: {
  baseline: () => Promise<RaceLaneResult>;
  challenger: () => Promise<RaceLaneResult>;
  multiVariableWarning: boolean;
}): Promise<PairedRaceResult> {
  // Workflow execution shouldn't transmit experimental usage or host analytics.
  process.env.MASTRA_TELEMETRY_DISABLED ??= "true";
  const { createStep, createWorkflow } = await import("@mastra/core/workflows");
  const { z } = await import("zod");
  const metrics = z.object({
    elapsedMs: z.number(),
    modelCalls: z.number(),
    toolCalls: z.number(),
    inputTokens: z.number().nullable(),
    outputTokens: z.number().nullable(),
    cachedTokens: z.number().nullable(),
    reasoningTokens: z.number().nullable(),
    estimatedCostUsd: z.number().nullable(),
  });
  const evaluation = z.object({
    passed: z.boolean(),
    score: z.number(),
    totalChecks: z.number(),
    passedChecks: z.number(),
    evaluatorVersion: z.string(),
    summary: z.string(),
    checks: z.array(z.object({
      id: z.string(),
      name: z.string(),
      category: z.enum(["functional", "ui", "regression", "security"]),
      passed: z.boolean(),
      durationMs: z.number(),
      detail: z.string(),
    })),
  });
  const lane = z.object({ metrics, evaluation: evaluation.optional(), failed: z.boolean() });
  const output = z.object({
    baseResult: lane,
    chalResult: lane,
    synthesis: z.object({
      orchestrator: z.literal("mastra"),
      winner: z.enum(["baseline", "challenger", "tie", "ungraded"]),
      headline: z.string(),
      caveat: z.string(),
      deltas: z.object({
        scoreDelta: z.number().nullable(),
        elapsedMsDelta: z.number(),
        toolCallsDelta: z.number(),
        modelCallsDelta: z.number(),
        costUsdDelta: z.number().nullable(),
      }),
    }),
  });
  const initial = z.object({ dispatch: z.literal("paired-race") });
  const baseline = createStep({
    id: "execute-baseline-and-grade",
    inputSchema: initial,
    outputSchema: lane,
    execute: async () => params.baseline(),
  });
  const challenger = createStep({
    id: "execute-challenger-and-grade",
    inputSchema: initial,
    outputSchema: lane,
    execute: async () => params.challenger(),
  });
  const compare = createStep({
    id: "compare-independent-grades",
    inputSchema: z.object({
      "execute-baseline-and-grade": lane,
      "execute-challenger-and-grade": lane,
    }),
    outputSchema: output,
    execute: async ({ inputData }): Promise<PairedRaceResult> => {
      const baseResult = inputData["execute-baseline-and-grade"];
      const chalResult = inputData["execute-challenger-and-grade"];
      const synthesis = synthesizeExperimentComparison({
        baselineMetrics: baseResult.metrics,
        challengerMetrics: chalResult.metrics,
        baselineEval: baseResult.evaluation,
        challengerEval: chalResult.evaluation,
        multiVariableWarning: params.multiVariableWarning,
        baselineFailed: baseResult.failed,
        challengerFailed: chalResult.failed,
      });
      return { baseResult, chalResult, synthesis };
    },
  });
  const workflow = createWorkflow({
    id: "harness-lab-paired-race",
    inputSchema: initial,
    outputSchema: output,
  }).parallel([baseline, challenger]).then(compare).commit();
  const run = await workflow.createRun();
  const result = await run.start({ inputData: { dispatch: "paired-race" } });
  if (result.status !== "success") {
    throw new Error(`Mastra paired race workflow ended with status ${result.status}.`);
  }
  return result.result;
}
