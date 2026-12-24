import type { RunMetrics, ConfigDiffItem } from "../types/harness";

type Role = "baseline" | "challenger";
interface DebriefRun {
  status: string;
  modelLabel: string;
  sandboxBackend: string;
  enabledModules: string[];
  metrics: RunMetrics;
  evaluation?: { passedChecks: number; totalChecks: number; evaluatorVersion: string; passed: boolean; score: number };
}
interface DebriefEvent {
  _id: string;
  seq: number;
  kind: string;
  title: string;
  toolName?: string;
}
export interface DebriefState {
  experiment: { status: string; changedVariables: ConfigDiffItem[]; multiVariableWarning?: boolean; runMode: string; };
  baselineRun: DebriefRun | null;
  challengerRun: DebriefRun | null;
  baselineEvents: DebriefEvent[];
  challengerEvents: DebriefEvent[];
}
export interface EvidenceRef {
  id: string;
  role: Role;
  seq: number;
}
export interface Observation {
  id: string;
  title: string;
  fact: string;
  evidence: EvidenceRef[];
  tone: "neutral" | "positive" | "caution";
}
export interface NextTrial { id: string; label: string; detail: string; }
export interface ComparisonDebrief {
  headline: string;
  caveat: string;
  observations: Observation[];
  nextTrials: NextTrial[];
}
export interface AiDebrief {
  headline: string;
  observations: Array<{ id: string; interpretation: string }>;
  nextTrialId: string;
  rationale: string;
}
const TERMINAL = new Set(["completed", "failed", "cancelled"]);
const MODULES = new Set(["plan_mode","goal_mode","parallel_tools","code_search","multi_edit","diff_inspector","read_before_edit","verification_loop","context_compaction","anchor_browser","firecrawl_docs","supermemory"]);
const moduleName = (id: string) => id.replaceAll("_", " ");
export function isDebriefComplete(state: DebriefState | null): state is DebriefState & {baselineRun: DebriefRun; challengerRun: DebriefRun} {
  return !!state?.baselineRun && !!state.challengerRun && TERMINAL.has(state.experiment.status) && TERMINAL.has(state.baselineRun.status) && TERMINAL.has(state.challengerRun.status);
}
const finite = (value: number | null | undefined): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const roleLabel = (role: Role) => role === "baseline" ? "Baseline" : "Challenger";
function metricPair(a: number | null | undefined, b: number | null | undefined, formatter: (v: number) => string): string {
  return `Baseline ${finite(a) ? formatter(a) : "not reported"} · Challenger ${finite(b) ? formatter(b) : "not reported"}.`;
}
function refs(events: DebriefEvent[], role: Role): EvidenceRef[] {
  return events.slice(0, 2).filter(e => e._id && Number.isSafeInteger(e.seq)).map(e => ({ id: e._id, role, seq: e.seq }));
}
function partnerEvent(e: DebriefEvent): "doc" | "browser" | "memory" | null {
  // The event title itself is untrusted. Recognize only known producer prefixes,
  // never pass the title, raw tool args, model thoughts, code, URLs or details to the model.
  if (/(?:error|unavailable|failed)/i.test(e.title)) return null;
  if (e.kind === "docs" && (/^Firecrawl scraped /i.test(e.title) || /^Firecrawl search:/i.test(e.title))) return "doc";
  if (e.kind === "browser" && /^Anchor Browser: /i.test(e.title)) return "browser";
  if (e.kind === "memory" && /^(?:Supermemory search \([1-9]\d* hits?\)|Supermemory saved note)/i.test(e.title)) return "memory";
  return null;
}
export function buildComparisonDebrief(state: DebriefState): ComparisonDebrief | null {
  if (!isDebriefComplete(state) || state.experiment.runMode !== "live") return null;
  const { baselineRun: a, challengerRun: b } = state;
  const ae = a.evaluation, be = b.evaluation;
  const comparable = !!ae && !!be && a.status === "completed" && b.status === "completed" &&
    ae.evaluatorVersion === be.evaluatorVersion && ae.totalChecks > 0 && ae.totalChecks === be.totalChecks &&
    ae.passedChecks >= 0 && be.passedChecks >= 0 && ae.passedChecks <= ae.totalChecks && be.passedChecks <= be.totalChecks;
  const headline = !comparable ? "Result incomplete or not directly comparable" : ae!.passedChecks === be!.passedChecks
    ? "Same verified correctness, different execution"
    : `${ae!.passedChecks > be!.passedChecks ? "Baseline" : "Challenger"} passed more checks in this run`;
  const observations: Observation[] = [{
    id: "correctness", title: "Verified outcome",
    fact: `Baseline ${ae && ae.totalChecks > 0 ? `${ae.passedChecks}/${ae.totalChecks}` : "not graded"} · Challenger ${be && be.totalChecks > 0 ? `${be.passedChecks}/${be.totalChecks}` : "not graded"}.` +
      (!comparable ? " Different, missing or incomplete evaluation; no winner is established." : ""),
    evidence: [...refs(state.baselineEvents.filter(e => e.kind === "eval"), "baseline"), ...refs(state.challengerEvents.filter(e => e.kind === "eval"), "challenger")],
    tone: comparable ? "positive" : "caution",
  }, {
    id: "duration", title: "Elapsed time",
    fact: metricPair(a.metrics.elapsedMs, b.metrics.elapsedMs, n => `${(n / 1000).toFixed(1)}s`),
    evidence: [], tone: "neutral",
  }, {
    id: "cost", title: "Estimated model spend",
    fact: metricPair(a.metrics.estimatedCostUsd, b.metrics.estimatedCostUsd, n => `$${n.toFixed(4)}`) + " Excludes unmeasured partner and infrastructure charges.",
    evidence: [], tone: "neutral",
  }, {
    id: "calls", title: "Execution workload",
    fact: metricPair(a.metrics.toolCalls, b.metrics.toolCalls, n => `${n} tool calls`) + " " + metricPair(a.metrics.modelCalls, b.metrics.modelCalls, n => `${n} model calls`),
    evidence: [], tone: "neutral",
  }];
  const groups = [
    { key: "doc", title: "Firecrawl documentation", description: "documentation responses" },
    { key: "browser", title: "Anchor Browser", description: "browser responses" },
    { key: "memory", title: "Supermemory", description: "nonempty searches or saved notes" },
  ] as const;
  for (const group of groups) {
    const before = state.baselineEvents.filter(e => partnerEvent(e) === group.key);
    const after = state.challengerEvents.filter(e => partnerEvent(e) === group.key);
    if (before.length + after.length) observations.push({
      id: group.key, title: group.title,
      fact: `Observed ${group.description}: baseline ${before.length}, challenger ${after.length}. This records tool activity, not impact on correctness.`,
      evidence: [...refs(before, "baseline"), ...refs(after, "challenger")], tone: "positive",
    });
  }
  const errors = (events: DebriefEvent[]) => events.filter(e => e.kind === "error" ||
    ((["docs","browser","memory","tool_end"].includes(e.kind)) && /(?:error|unavailable|failed)/i.test(e.title)));
  const beforeErrors = errors(state.baselineEvents), afterErrors = errors(state.challengerEvents);
  if (beforeErrors.length + afterErrors.length) observations.push({
    id: "errors", title: "Recorded friction",
    fact: `Baseline ${beforeErrors.length} · Challenger ${afterErrors.length} error or unavailable events. Multiple events may represent one incident.`,
    evidence: [...refs(beforeErrors, "baseline"), ...refs(afterErrors, "challenger")], tone: "caution",
  });
  const aModules = a.enabledModules.filter(id => MODULES.has(id));
  const bModules = b.enabledModules.filter(id => MODULES.has(id));
  const added = bModules.filter(id => !aModules.includes(id));
  const removed = aModules.filter(id => !bModules.includes(id));
  const nextTrials: NextTrial[] = [{ id: "repeat", label: "Repeat the same pair", detail: "Run independent paired repeats from the same snapshot to estimate variability." }];
  for (const id of [...new Set([...added, ...removed])].slice(0, 8)) {
    nextTrials.push({ id: `isolate-${id}`, label: `Isolate ${moduleName(id)}`, detail: "Hold model, task, sandbox, grader and all other configuration constant. Toggle only this module and run paired repeats." });
  }
  const varied = !!state.experiment.multiVariableWarning || state.experiment.changedVariables.length > 1 || a.modelLabel !== b.modelLabel || a.sandboxBackend !== b.sandboxBackend;
  return {
    headline, observations, nextTrials,
    caveat: `One comparison is an observation, not a causal result.${varied ? " Several settings changed; this run cannot isolate the effect of a single mechanism." : ""}${!comparable ? " Incomplete or mismatched verification limits interpretation." : ""} Counts describe captured events; missing or truncated telemetry may hide activity.`,
  };
}

function prose(value: unknown, max: number): value is string {
  // Input is selected facts only. Also reject free-form citations, numerical or
  // unqualified causal claims (numbers remain on deterministic cards).
  return typeof value === "string" && value.trim().length > 0 && value.length <= max &&
    !/[<>\n\r\d]|https?:|\b(?:proved?|proves|guarantee\w*|caused?|causes|causal impact|because of|due to|attributable|statistically significant)\b/i.test(value);
}
export function validateAiDebrief(raw: unknown, report: ComparisonDebrief): AiDebrief | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Partial<AiDebrief>;
  if (!prose(data.headline, 100) || !prose(data.rationale, 220) || !Array.isArray(data.observations) ||
      data.observations.length < 1 || data.observations.length > 3 ||
      typeof data.nextTrialId !== "string" || !report.nextTrials.some(t => t.id === data.nextTrialId)) return null;
  const ids = new Set<string>();
  for (const item of data.observations) {
    if (!item || typeof item.id !== "string" || ids.has(item.id) ||
      !report.observations.some(o => o.id === item.id) || !prose(item.interpretation, 160)) return null;
    ids.add(item.id);
  }
  return {headline: data.headline.trim(), rationale: data.rationale.trim(), observations: data.observations.map(i => ({id: i.id, interpretation: i.interpretation.trim()})), nextTrialId: data.nextTrialId};
}

/** Projection for the optional model call: no raw user/task content, ids, prompt,
 * traces, source code, settings' values, paths, URLs, memory notes, or secrets. */
export function makeModelBrief(report: ComparisonDebrief): string {
  return JSON.stringify({
    outcome: report.headline,
    caveat: report.caveat,
    observations: report.observations.map(({ id, title, fact }) => ({ id, title, fact })),
    nextTrials: report.nextTrials.map(({ id, label }) => ({ id, label })),
  });
}
