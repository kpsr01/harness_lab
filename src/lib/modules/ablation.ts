import type { ConfigDiffItem, EvaluationResult, HarnessConfig, ModuleId, RunMetrics } from "@/lib/types/harness";
import { computeHarnessDiff, MODULE_REGISTRY } from "./registry";
import { hasCompleteGrade } from "@/lib/grader/validity";

export function buildAblationPair(base: HarnessConfig, moduleId: ModuleId): {
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  changedVariables: ConfigDiffItem[];
  moduleId: ModuleId;
} {
  const baseline = structuredClone(base);
  const challenger = structuredClone(base);
  baseline.enabledModules = baseline.enabledModules.filter((id) => id !== moduleId);
  delete baseline.moduleOptions[moduleId];
  challenger.enabledModules = [...baseline.enabledModules, moduleId];
  challenger.moduleOptions[moduleId] = {
    ...MODULE_REGISTRY[moduleId].defaultOptions,
    ...base.moduleOptions[moduleId],
  };
  // Parallel mode is the implementation detail of the explicit feature switch.
  // Normalize both to sequential native execution so only the module itself differs.
  if (moduleId === "parallel_tools") {
    baseline.toolExecutionMode = "sequential";
    challenger.toolExecutionMode = "sequential";
  }
  baseline.name = `${base.name} · control`;
  baseline.slug = `${base.slug}-control`;
  challenger.name = `${base.name} + ${MODULE_REGISTRY[moduleId].shortLabel}`;
  challenger.slug = `${base.slug}-${moduleId}`;
  challenger.parentSlug = baseline.slug;
  return { baseline, challenger, changedVariables: computeHarnessDiff(baseline, challenger), moduleId };
}

export interface AblationRunObservation {
  status: string;
  metrics: RunMetrics;
  evaluation?: EvaluationResult | null;
}

export interface AblationTrial {
  baseline: AblationRunObservation;
  challenger: AblationRunObservation;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const midpoint = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[midpoint] : (sorted[midpoint-1]+sorted[midpoint])/2;
}

function summarize(runs: AblationRunObservation[]) {
  const graded = runs.filter((r) => r.evaluation && r.evaluation.totalChecks > 0);
  const durations = runs.map((r) => r.metrics.elapsedMs).filter(Number.isFinite);
  const costs = runs.map((r) => r.metrics.estimatedCostUsd).filter((n): n is number => n !== null && Number.isFinite(n));
  return {
    gradedCount: graded.length,
    passRate: graded.length ? graded.filter((r) => r.evaluation?.passed).length / graded.length : null,
    medianElapsedMs: median(durations),
    medianCostUsd: median(costs),
    elapsedRangeMs: (durations.length ? [Math.min(...durations), Math.max(...durations)] : null) as [number,number] | null,
  };
}

/** Aggregate only pairs with the same completed grader version. Failed/partial
 * execution is counted as excluded, never silently promoted to a passing trial.
 * Caller groups identical task/config fingerprints before aggregation. */
export function summarizeAblationTrials(trials: AblationTrial[]) {
  const comparable = trials.filter(({baseline, challenger}) =>
    baseline.status === "completed" && challenger.status === "completed" &&
    hasCompleteGrade(baseline.evaluation) && hasCompleteGrade(challenger.evaluation) &&
    baseline.evaluation.totalChecks === challenger.evaluation.totalChecks &&
    baseline.evaluation.evaluatorVersion === challenger.evaluation.evaluatorVersion
  );
  return {
    trialCount: trials.length,
    comparableTrials: comparable.length,
    baseline: summarize(comparable.map((trial) => trial.baseline)),
    challenger: summarize(comparable.map((trial) => trial.challenger)),
    caveat: `Descriptive paired results only (n=${comparable.length}/${trials.length}). Failed, ungraded or non-comparable pairs excluded; not evidence of statistical significance.`,
  };
}
