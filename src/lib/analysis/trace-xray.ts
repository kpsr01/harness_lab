import type { ModuleId } from "@/lib/types/harness";

export type TraceRole = "baseline" | "challenger";
export type TraceCategory = "setup" | "work" | "change" | "docs" | "browser" | "memory" | "verify" | "error" | "repeat";

export interface TraceEvent {
  _id?: string;
  seq: number;
  timestamp: number;
  kind: string;
  title: string;
  detail: string;
  toolName?: string;
  payloadJson?: string;
}

export interface TraceRun {
  status: string;
  startedAt?: number;
  completedAt?: number;
  enabledModules: string[];
  metrics: { elapsedMs: number; estimatedCostUsd: number | null };
  evaluation?: {
    score: number;
    passed: boolean;
    totalChecks: number;
    passedChecks: number;
    evaluatorVersion: string;
    checks: Array<{ name: string; category: string; passed: boolean }>;
  };
}

export interface TraceMark {
  id: string;
  role: TraceRole;
  offsetMs: number;
  category: TraceCategory;
  event: TraceEvent;
  /** An observed response; not a claim of causal contribution. */
  positiveEvidence: boolean;
}

export interface LaneTrace {
  role: TraceRole;
  marks: TraceMark[];
  evidenceCount: number;
  errorCount: number;
  repeatedCalls: number;
  firstChangeMs: number | null;
}

export interface AlignedTrace {
  startTime: number;
  durationMs: number;
  baseline: LaneTrace;
  challenger: LaneTrace;
}

export interface TrialProposal {
  sourceRole: TraceRole;
  moduleId: ModuleId;
  operation: "enable" | "disable";
  title: string;
  evidence: string;
  hypothesis: string;
  caveat: string;
}

export const categoryLabels: Record<TraceCategory, string> = {
  setup: "Lifecycle",
  work: "Agent calls",
  change: "File changes",
  docs: "Documentation",
  browser: "Browser",
  memory: "Memory",
  verify: "Verification",
  error: "Error / failure",
  repeat: "Repeated call",
};

const partnerCategoryToModule: Partial<Record<TraceCategory, ModuleId>> = {
  docs: "firecrawl_docs",
  browser: "anchor_browser",
  memory: "supermemory",
};

const categoryPriority: Record<TraceCategory, number> = {
  setup: 0, work: 1, change: 2, verify: 3, docs: 4, browser: 4, memory: 4, repeat: 5, error: 6,
};

function parseExitCode(event: TraceEvent): number | null {
  if (event.payloadJson) {
    try {
      const raw = JSON.parse(event.payloadJson) as { exitCode?: unknown };
      if (typeof raw.exitCode === "number") return raw.exitCode;
    } catch { /* malformed or truncated diagnostic payload */ }
  }
  const titleOrDetail = event.kind === "eval" ? event.title : event.detail;
  const match = titleOrDetail.match(/^\(exit\s+(-?\d+)\b|\(exit\s+(-?\d+)\)/i);
  return match ? Number(match[1] ?? match[2]) : null;
}

/** Use typed event kinds and explicit status messages, not arbitrary failures named in tool arguments. */
function failed(event: TraceEvent): boolean {
  if (event.kind === "error") return true;
  if (event.kind === "terminal" || event.kind === "eval") {
    const exitCode = parseExitCode(event);
    if (exitCode !== null && exitCode !== 0) return true;
    if (event.kind === "eval") return /^(?:Verification FAILED|Grader failed)/i.test(event.title);
    return false;
  }
  if (event.kind === "tool_end") return /\bfailed$/i.test(event.title);
  if (event.kind === "docs") return /^Firecrawl(?: search)? error$/i.test(event.title);
  if (event.kind === "browser") return /^Anchor Browser error$/i.test(event.title);
  if (event.kind === "memory") return /^(?:memory_\w+ unavailable|Supermemory.*(?:seeding failed| error| unavailable))$/i.test(event.title);
  return false;
}

function classify(event: TraceEvent): { category: TraceCategory; positiveEvidence: boolean } {
  if (failed(event)) return { category: "error", positiveEvidence: false };
  switch (event.kind) {
    case "lifecycle": return { category: "setup", positiveEvidence: false };
    case "file_change": return { category: "change", positiveEvidence: false };
    case "docs": {
      const resultCount = event.detail.match(/^(\d+) results? retrieved/i);
      const positiveEvidence = /^Firecrawl scraped\s/i.test(event.title)
        ? /\([1-9]\d* chars\)/i.test(event.detail)
        : /^Firecrawl search:/i.test(event.title) && !!resultCount && Number(resultCount[1]) > 0;
      return { category: "docs", positiveEvidence };
    }
    case "browser": return {
      category: "browser", positiveEvidence: /^Anchor Browser:\s/i.test(event.title) && !!event.detail.trim(),
    };
    case "memory": {
      const hits = event.title.match(/Supermemory search \((\d+) hits?\)/i);
      // Saved project notes are transfers, not evidence of a context retrieval/use.
      return { category: "memory", positiveEvidence: !!hits && Number(hits[1]) > 0 };
    }
    case "eval": return { category: "verify", positiveEvidence: false };
    default: return { category: "work", positiveEvidence: false };
  }
}

/** Repeated call only when identical tool name AND arguments are observed in 3+ consecutive calls
 * without a recorded file change; never call it an actual reasoning loop. */
function analyzeLane(role: TraceRole, events: readonly TraceEvent[], startTime: number): LaneTrace {
  const sorted = [...events].filter(event => Number.isFinite(event.timestamp)).sort((a, b) => a.timestamp - b.timestamp || a.seq - b.seq);
  let lastCall: string | null = null;
  let repeatCount = 0;
  const marks: TraceMark[] = [];
  for (const event of sorted) {
    let { category, positiveEvidence } = classify(event);
    if (event.kind === "file_change") {
      lastCall = null;
      repeatCount = 0;
    }
    if (event.kind === "tool_start") {
      const raw = event.detail.trim();
      let signature: string | null = null;
      // Logs can be truncated. Only match complete JSON arguments, never unknown/truncated input.
      if (raw) {
        try { signature = (event.toolName ?? event.title) + ":" + JSON.stringify(JSON.parse(raw)); }
        catch { /* skip incomplete signatures */ }
      }
      if (signature !== null && signature === lastCall) {
        repeatCount += 1;
        if (repeatCount >= 3) { category = "repeat"; positiveEvidence = false; }
      } else {
        repeatCount = signature === null ? 0 : 1;
      }
      lastCall = signature;
    }
    marks.push({
      id: event._id ?? role + ":" + event.seq + ":" + event.timestamp,
      role,
      offsetMs: Math.max(0, event.timestamp - startTime),
      category,
      positiveEvidence,
      event,
    });
  }
  return {
    role, marks,
    evidenceCount: marks.filter((mark) => mark.positiveEvidence).length,
    errorCount: marks.filter((mark) => mark.category === "error").length,
    repeatedCalls: marks.filter((mark) => mark.category === "repeat").length,
    firstChangeMs: marks.find((mark) => mark.category === "change")?.offsetMs ?? null,
  };
}

/** A single shared recorded wall-clock origin; don't normalize lanes independently or fake per-tool timings. */
export function alignTraces(
  baselineEvents: readonly TraceEvent[],
  challengerEvents: readonly TraceEvent[],
  baselineRun?: TraceRun | null,
  challengerRun?: TraceRun | null,
): AlignedTrace {
  const timestamps = [...baselineEvents, ...challengerEvents].map((event) => event.timestamp).filter(Number.isFinite);
  const starts = [baselineRun?.startedAt, challengerRun?.startedAt, ...timestamps].filter(
    (n): n is number => typeof n === "number" && Number.isFinite(n),
  );
  const startTime = starts.length > 0 ? Math.min(...starts) : 0;
  const ends = [startTime, ...timestamps, baselineRun?.completedAt, challengerRun?.completedAt].filter(
    (n): n is number => typeof n === "number" && Number.isFinite(n),
  );
  const durationMs = Math.max(0, Math.max(...ends) - startTime);
  return {
    startTime, durationMs,
    baseline: analyzeLane("baseline", baselineEvents, startTime),
    challenger: analyzeLane("challenger", challengerEvents, startTime),
  };
}

export interface TraceBucket {
  marks: TraceMark[];
  category: TraceCategory | null;
  lastMs: number;
}

/** Density buckets with an explicit semantic priority to keep crowded traces inspectable. */
export function bucketTrace(marks: readonly TraceMark[], durationMs: number, count = 48): TraceBucket[] {
  const result = Array.from({ length: count }, (_, i): TraceBucket => ({
    marks: [], category: null, lastMs: durationMs * (i + 1) / count,
  }));
  for (const mark of marks) {
    const index = Math.min(count - 1, Math.max(0, Math.floor(mark.offsetMs / Math.max(durationMs, 1) * count)));
    const bucket = result[index];
    bucket.marks.push(mark);
    if (!bucket.category || categoryPriority[mark.category] > categoryPriority[bucket.category]) bucket.category = mark.category;
  }
  for (const bucket of result) {
    if (bucket.marks.length) bucket.lastMs = Math.max(...bucket.marks.map((mark) => mark.offsetMs));
  }
  return result;
}

function hasComparableGrade(baseline?: TraceRun | null, challenger?: TraceRun | null): boolean {
  const a = baseline?.evaluation;
  const b = challenger?.evaluation;
  return Boolean(
    baseline?.status === "completed" && challenger?.status === "completed" &&
    a && b && a.totalChecks > 0 && a.totalChecks === b.totalChecks && a.evaluatorVersion === b.evaluatorVersion &&
    !/^(?:custom-)/i.test(a.evaluatorVersion) && Number.isFinite(a.passedChecks) && Number.isFinite(b.passedChecks) &&
    !a.checks.some(check => /^grader (?:error|failed)|^grading failure/i.test(check.name)) &&
    !b.checks.some(check => /^grader (?:error|failed)|^grading failure/i.test(check.name)),
  );
}

export interface TraceVerdict {
  winner: TraceRole | null;
  label: string;
  description: string;
}

/** Promote only a comparable, verified result. Tied quality with missing cost or a speed/cost trade-off is not a winner. */
export function traceVerdict(baseline?: TraceRun | null, challenger?: TraceRun | null): TraceVerdict {
  if (!hasComparableGrade(baseline, challenger)) {
    return { winner: null, label: "No verified preference", description: "Both lanes need completed, comparable independent checks." };
  }
  const a = baseline!;
  const b = challenger!;
  if (a.evaluation!.passedChecks !== b.evaluation!.passedChecks) {
    const winner = a.evaluation!.passedChecks > b.evaluation!.passedChecks ? "baseline" : "challenger";
    return { winner, label: winner === "baseline" ? "Baseline scored higher" : "Challenger scored higher", description: "More independent checks passed in this run; not a general performance guarantee." };
  }
  const aCost = a.metrics.estimatedCostUsd;
  const bCost = b.metrics.estimatedCostUsd;
  if (a.evaluation!.passed && b.evaluation!.passed && aCost !== null && bCost !== null && Number.isFinite(aCost) && Number.isFinite(bCost) && Number.isFinite(a.metrics.elapsedMs) && Number.isFinite(b.metrics.elapsedMs) && a.metrics.elapsedMs > 0 && b.metrics.elapsedMs > 0) {
    const aBetter = aCost <= bCost && a.metrics.elapsedMs <= b.metrics.elapsedMs && (aCost < bCost || a.metrics.elapsedMs < b.metrics.elapsedMs);
    const bBetter = bCost <= aCost && b.metrics.elapsedMs <= a.metrics.elapsedMs && (bCost < aCost || b.metrics.elapsedMs < a.metrics.elapsedMs);
    if (aBetter || bBetter) return {
      winner: aBetter ? "baseline" : "challenger",
      label: aBetter ? "Baseline was more efficient" : "Challenger was more efficient",
      description: "Equal check count, with no worse recorded latency or estimated model cost in this run.",
    };
  }
  return { winner: null, label: "No clear winner", description: "Equal check count; cost/latency trade-off, tie or unavailable metrics." };
}

const caveat = "Keep model, prompt, task, snapshot, budgets and every other module fixed. Repeat runs; a single observation is not causal evidence.";

export function suggestNextTrial(
  trace: AlignedTrace,
  baseline?: TraceRun | null,
  challenger?: TraceRun | null,
  availableModules?: readonly ModuleId[],
): TrialProposal | null {
  if (!hasComparableGrade(baseline, challenger)) return null;
  const arms = [
    { role: "baseline" as const, run: baseline!, lane: trace.baseline },
    { role: "challenger" as const, run: challenger!, lane: trace.challenger },
  ];
  const available = availableModules ? new Set(availableModules) : null;
  const canAdd = (run: TraceRun, module: ModuleId) => !run.enabledModules.includes(module) && (!available || available.has(module));
  const make = (sourceRole: TraceRole, moduleId: ModuleId, operation: "enable" | "disable", title: string, evidence: string, hypothesis: string): TrialProposal =>
    ({ sourceRole, moduleId, operation, title, evidence, hypothesis, caveat });

  const weaker = [...arms].sort((a, b) => a.run.evaluation!.passedChecks - b.run.evaluation!.passedChecks);
  const low = weaker[0], high = weaker[1];
  if (low.run.evaluation!.passedChecks < high.run.evaluation!.passedChecks) {
    // Positive partner call in the stronger lane + opportunity to isolate the corresponding module.
    const signal = high.lane.marks.find((mark) =>
      mark.positiveEvidence && !!partnerCategoryToModule[mark.category] &&
      high.run.enabledModules.includes(partnerCategoryToModule[mark.category]!) &&
      canAdd(low.run, partnerCategoryToModule[mark.category]!),
    );
    if (signal) {
      const moduleId = partnerCategoryToModule[signal.category]!;
      return make(low.role, moduleId, "enable", "Isolate a partner capability",
        `${high.role === "baseline" ? "Baseline" : "Challenger"} recorded a ${categoryLabels[signal.category].toLowerCase()} response at ${(signal.offsetMs / 1000).toFixed(1)}s and passed ${high.run.evaluation!.passedChecks}/${high.run.evaluation!.totalChecks} checks. The other lane did not have this module.`,
        "Adding just this capability to the lower-scoring harness may close the check gap. Test it rather than crediting it automatically.");
    }
  }

  for (const arm of weaker) {
    if (!arm.run.evaluation!.passed && canAdd(arm.run, "verification_loop")) {
      const failedCount = arm.run.evaluation!.totalChecks - arm.run.evaluation!.passedChecks;
      if (failedCount > 0) return make(arm.role, "verification_loop", "enable", "Test structured verification",
        `${failedCount} independent check(s) failed; the lane did not have the structured verify tool.`,
        "An explicit verification tool may encourage checks that catch regressions before submission.");
    }
    if (arm.lane.repeatedCalls > 0 && canAdd(arm.run, "goal_mode")) {
      return make(arm.role, "goal_mode", "enable", "Test a goal checkpoint",
        `${arm.lane.repeatedCalls} repeated-call signal(s) followed at least two identical consecutive tool calls.`,
        "Explicit goal checkpoints may help reorient progress; they could also add cost. Measure both.");
    }
    if (arm.run.enabledModules.includes("anchor_browser") && arm.lane.marks.some((mark) => mark.category === "error" && mark.event.kind === "browser") &&
      !arm.lane.marks.some((mark) => mark.category === "browser" && mark.positiveEvidence)) {
      return make(arm.role, "anchor_browser", "disable", "Test without the failing browser tool",
        "The browser module emitted an error and no successful browser response was captured in this lane.",
        "Removing it may reduce overhead or make the task harder. Run an otherwise identical control.");
    }
  }

  // Equal verified outcomes plus multiple enabled but unobserved tools: test a removal, not a recommendation to discard.
  if (baseline!.evaluation!.passedChecks === challenger!.evaluation!.passedChecks) {
    for (const arm of arms) {
      const other = arms.find((candidate) => candidate.role !== arm.role)!;
      const unused = (Object.entries(partnerCategoryToModule) as [TraceCategory, ModuleId][]).find(([category, module]) =>
        arm.run.enabledModules.includes(module) && !other.run.enabledModules.includes(module) &&
        !arm.lane.marks.some((mark) => mark.category === category || (
          mark.category === "error" && mark.event.kind === category
        ) || mark.event.kind === "tool_start" && (
          category === "docs" ? mark.event.toolName?.startsWith("docs_") : category === "memory" ? mark.event.toolName?.startsWith("memory_") : ["browser_inspect","browser_code"].includes(mark.event.toolName ?? "")
        )),
      );
      if (unused) return make(arm.role, unused[1], "disable", "Test whether an unused capability is needed",
        "Both lanes passed the same number of checks; this partner capability was enabled but no invocation was captured.",
        "Removing the module may shrink the tool surface without harming results. Verify across repeated trials.");
    }
  }
  return null;
}
