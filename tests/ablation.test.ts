import { describe, expect, it } from "vitest";
import { buildAblationPair, summarizeAblationTrials } from "@/lib/modules/ablation";
import { computeHarnessDiff, createBaselineHarness } from "@/lib/modules/registry";
import type { EvaluationResult, RunMetrics } from "@/lib/types/harness";

const evaluation = (passed: boolean): EvaluationResult => ({
  passed, score: passed ? 1 : 0, passedChecks: passed ? 1 : 0, totalChecks: 1,
  evaluatorVersion: "grader-v1", summary: "", checks: [],
});
const run = (elapsedMs: number, cost: number | null, passed: boolean) => ({
  status: "completed", evaluation: evaluation(passed),
  metrics: {
    elapsedMs, estimatedCostUsd: cost, inputTokens: null, outputTokens: null,
    reasoningTokens: null, cachedTokens: null, modelCalls: 1, toolCalls: 1,
  } satisfies RunMetrics,
});

describe("Controlled ablation studies", () => {
  it("varies exactly one module without mutating the original or its model/budget", () => {
    const baseline = createBaselineHarness();
    baseline.enabledModules = ["goal_mode", "parallel_tools"];
    baseline.moduleOptions = { goal_mode: { maxFollowUps: 1 }};
    const pair = buildAblationPair(baseline, "parallel_tools");
    expect(pair.baseline.enabledModules).toEqual(["goal_mode"]);
    expect(pair.challenger.enabledModules).toEqual(["goal_mode", "parallel_tools"]);
    expect(pair.changedVariables).toHaveLength(1);
    expect(pair.baseline.model).toEqual(pair.challenger.model);
    expect(pair.baseline.budgets).toEqual(pair.challenger.budgets);
    expect(baseline.enabledModules).toEqual(["goal_mode", "parallel_tools"]);
  });

  it("tracks model inference changes and budget caps", () => {
    const a = createBaselineHarness(), b = structuredClone(a);
    b.model.temperature = 0.7;
    b.model.maxTokens = 100;
    b.budgets.maxCostUsd = 0.3;
    expect(computeHarnessDiff(a,b).map(d => d.field)).toEqual(["Temperature", "Token Limit", "Budgets"]);
  });

  it("does not treat evaluator/browser errors as benchmark outcomes", () => {
    const failedGrade = {...run(100, 0.02, false), evaluation: {
      ...evaluation(false), checks: [{id:"ui", name:"browser", category:"ui" as const, durationMs:2, passed:false, detail:"Chromium preview unavailable: missing executable"}],
    }};
    const result = summarizeAblationTrials([{baseline: failedGrade, challenger: run(80, 0.01, true)}]);
    expect(result.trialCount).toBe(1);
    expect(result.comparableTrials).toBe(0);
    expect(result.challenger.passRate).toBeNull();
  });

  it("reports paired medians, pass rate, ranges, missing cost, and excludes unfinished trials", () => {
    const summary = summarizeAblationTrials([
      { baseline: run(100, null, true), challenger: run(80, 0.01, true) },
      { baseline: run(400, null, false), challenger: run(123, 0.03, true) },
      { baseline: {...run(200, 0.04, true), status: "failed"}, challenger: run(100,0.01,true) },
    ]);
    expect(summary.trialCount).toBe(3);
    expect(summary.comparableTrials).toBe(2);
    expect(summary.baseline.passRate).toBe(0.5);
    expect(summary.challenger.passRate).toBe(1);
    expect(summary.baseline.medianElapsedMs).toBe(250);
    expect(summary.challenger.medianCostUsd).toBe(0.02);
    expect(summary.baseline.medianCostUsd).toBeNull();
    expect(summary.baseline.elapsedRangeMs).toEqual([100,400]);
  });
});
