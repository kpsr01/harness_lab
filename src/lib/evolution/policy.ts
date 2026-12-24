import type { EvaluationResult, RunMetrics } from "../types/harness";

export type Objective = "correctness" | "cost" | "latency";
export type Decision = "accepted" | "rejected" | "inconclusive" | "validated" | "regressed" | "unchanged";

export interface Observation {
  status: string;
  evaluation?: EvaluationResult | null;
  metrics: RunMetrics;
}
export interface Score {
  score: number | null;
  passed: boolean | null;
  totalChecks: number | null;
  passedChecks: number | null;
  elapsedMs: number | null;
  costUsd: number | null;
  toolCalls: number | null;
  modelCalls: number | null;
  inputTokens: number | null;
}

export function scoreOf(run?: Observation | null): Score {
  const grade = run?.evaluation;
  const complete = !!grade && grade.totalChecks > 0 && !grade.checks.some(c =>
    c.id === "grader-error" || c.detail.startsWith("Chromium preview unavailable:"));
  return {
    score: complete ? grade.score : null,
    passed: complete ? grade.passed : null,
    totalChecks: complete ? grade.totalChecks : null,
    passedChecks: complete ? grade.passedChecks : null,
    elapsedMs: run?.metrics.elapsedMs ?? null,
    costUsd: run?.metrics.estimatedCostUsd ?? null,
    toolCalls: run?.metrics.toolCalls ?? null, modelCalls: run?.metrics.modelCalls ?? null, inputTokens: run?.metrics.inputTokens ?? null,
  };
}

export function decidePair(
  baseline: Observation | null, variant: Observation | null, objective: Objective,
  kind: "training" | "holdout", evaluatorVersion: string,
): { decision: Decision; reason: string } {
  const b = scoreOf(baseline), c = scoreOf(variant);
  const bg = baseline?.evaluation, cg = variant?.evaluation;
  if (baseline?.status !== "completed" || variant?.status !== "completed" ||
      b.score === null || c.score === null || !bg || !cg ||
      bg.evaluatorVersion !== evaluatorVersion || cg.evaluatorVersion !== evaluatorVersion ||
      bg.totalChecks !== cg.totalChecks || bg.checks.some(check => !cg.checks.some(other => other.id === check.id))) {
    return { decision: "inconclusive", reason: "A complete comparable pair from the frozen evaluator is required." };
  }
  const lost = bg.checks.filter(check => check.passed && !cg.checks.find(other => other.id === check.id)?.passed);
  const holdout = kind === "holdout";
  const reject = holdout ? "regressed" : "rejected";
  const accept = holdout ? "validated" : "accepted";
  if (lost.length || c.score < b.score) return { decision: reject, reason: "Independent grader found a correctness regression." };
  if (c.score > b.score) return { decision: accept, reason: "Higher independent score with no individually regressed checks." };
  if (objective !== "correctness") {
    const before = objective === "cost" ? b.costUsd : b.elapsedMs;
    const after = objective === "cost" ? c.costUsd : c.elapsedMs;
    if (before === null || after === null || before <= 0 || !Number.isFinite(after)) {
      return { decision: "inconclusive", reason: "Equal correctness but selected efficiency metric is unavailable." };
    }
    if (after <= before * 0.90) return { decision: accept, reason: "Equal correctness with at least 10% improvement in selected efficiency metric." };
    if (holdout && after > before * 1.10) return { decision: "regressed", reason: "Equal correctness but selected metric worsened by more than 10%." };
  }
  return { decision: holdout ? "unchanged" : "rejected", reason: "No material improvement demonstrated; preserve the incumbent." };
}


export function chooseNextModule(allowed:string[], tried:string[], evidence?:Score) {
  const candidates=allowed.filter(id=>!tried.includes(id));
  if(!candidates.length) throw new Error("No untried approved module remains.");
  const prefer=(ids:string[],reason:string)=>{
    const module=candidates.find(id=>ids.includes(id));
    return module?{module,reason}:undefined;
  };
  if(evidence){
    if(evidence.passedChecks!==null&&evidence.totalChecks!==null&&evidence.passedChecks<evidence.totalChecks){
      const option=prefer(["verification_loop","diff_inspector","read_before_edit","plan_mode","goal_mode"],"Prior incumbent missed independent checks; try an approved verification or planning capability.");
      if(option)return option;
    }
    if((evidence.inputTokens??0)>=10000){
      const option=prefer(["context_compaction"],"Prior incumbent consumed at least 10,000 input tokens; try compaction.");
      if(option)return option;
    }
    if((evidence.toolCalls??0)>=8){
      const option=prefer(["code_search","parallel_tools","multi_edit"],"Prior incumbent made at least 8 tool calls; try an approved structured or parallel tool capability.");
      if(option)return option;
    }
    if((evidence.modelCalls??0)>=6){
      const option=prefer(["plan_mode","goal_mode","context_compaction"],"Prior incumbent made at least 6 model calls; test a planning or context intervention.");
      if(option)return option;
    }
  }
  return {module:candidates[0],reason:evidence?"No matching intervention for prior evidence; use the next operator-approved module.":"First trial uses the operator-approved module order (no preceding evidence)."};
}
