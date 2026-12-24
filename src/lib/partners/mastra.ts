import { Mastra } from "@mastra/core";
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
const mastraInstance = new Mastra({});

export interface OrchestratedComparisonSummary {
  orchestrator: "mastra";
  winner: "baseline" | "challenger" | "tie";
  headline: string;
  caveat: string;
  deltas: {
    scoreDelta: number;
    elapsedMsDelta: number;
    toolCallsDelta: number;
    modelCallsDelta: number;
    costUsdDelta: number | null;
  };
}

export function getMastraOrchestrator(): Mastra {
  return mastraInstance;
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
}): OrchestratedComparisonSummary {
  const baseScore = params.baselineEval?.score ?? 0;
  const chalScore = params.challengerEval?.score ?? 0;
  const scoreDelta = Number((chalScore - baseScore).toFixed(2));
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

  let winner: "baseline" | "challenger" | "tie" = "tie";
  if (scoreDelta > 0) {
    winner = "challenger";
  } else if (scoreDelta < 0) {
    winner = "baseline";
  } else if (elapsedMsDelta < -500) {
    winner = "challenger";
  } else if (elapsedMsDelta > 500) {
    winner = "baseline";
  }

  const headline =
    scoreDelta > 0
      ? `Challenger led by +${Math.round(scoreDelta * 100)}% verified score (${elapsedMsDelta <= 0 ? `${Math.abs(elapsedMsDelta)}ms faster` : `${elapsedMsDelta}ms slower`}).`
      : scoreDelta < 0
        ? `Baseline outperformed Challenger by +${Math.round(Math.abs(scoreDelta) * 100)}% verified score.`
        : winner === "challenger"
          ? `Tied on verified score (${Math.round(chalScore * 100)}%); Challenger finished ${Math.abs(elapsedMsDelta)}ms faster.`
          : winner === "baseline"
            ? `Tied on verified score (${Math.round(baseScore * 100)}%); Baseline finished ${Math.abs(elapsedMsDelta)}ms faster.`
            : `Baseline and Challenger tied on verified correctness (${Math.round(baseScore * 100)}%).`;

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
