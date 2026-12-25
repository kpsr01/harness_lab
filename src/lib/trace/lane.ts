import { hasCompleteGrade } from "@/lib/grader/validity";
import { toolInline } from "@/lib/copy";
import type { EvaluationResult } from "@/lib/types/harness";

/** The subset of a Convex run and its events that the interface draws. */
export interface RunLike {
  status: string;
  startedAt?: number;
  modelLabel: string;
  enabledModules: string[];
  metrics: { elapsedMs: number; toolCalls: number; estimatedCostUsd: number | null };
  evaluation?: EvaluationResult;
  errorMessage?: string;
}
export interface EventLike {
  seq: number; timestamp: number; kind: string; title: string; detail: string; toolName?: string; payloadJson?: string;
}

export type StepKind = "run" | "write" | "read" | "partner" | "check" | "other";
export interface Step {
  /** Milliseconds since this agent started. */
  start: number;
  end: number;
  kind: StepKind;
  label: string;
  detail: string;
  failed: boolean;
}
export interface Lane {
  status: string;
  model: string;
  tools: string[];
  steps: Step[];
  /** What the agent said between tool calls. */
  notes: Array<{ at: number; text: string }>;
  /** Wall-clock time the agent began, for a live playhead. */
  origin: number | null;
  codingEnd: number | null;
  gradedAt: number | null;
  elapsedMs: number;
  toolCalls: number;
  costUsd: number | null;
  /** Present only for a complete independent grade. */
  grade: { passed: number; total: number; version: string; checks: Array<{ name: string; passed: boolean; detail: string }> } | null;
  error?: string;
}

const PARTNER_TOOLS = new Set(["docs_fetch", "docs_search", "browser_inspect", "browser_code", "memory_search", "memory_save"]);
const WRITE_TOOLS = new Set(["write", "edit", "batch_edit"]);
const READ_TOOLS = new Set(["read", "grep_files", "find_files", "inspect_diff"]);

const stripUrl = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
function argument(detail: string, key: string): string | undefined {
  try {
    const value = (JSON.parse(detail) as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
  } catch { return undefined; }
}

function describe(tool: string, start: EventLike, result?: EventLike): string {
  const title = result?.title ?? "";
  if (tool === "bash") return title.replace(/^\$ /, "") || argument(start.detail, "command") || "Shell command";
  if (tool === "docs_fetch") return `Read ${stripUrl(title.match(/^Firecrawl scraped (.+)$/)?.[1] ?? argument(start.detail, "url") ?? "a page")}`;
  if (tool === "docs_search") return `Searched the web for “${title.match(/^Firecrawl search: (.+)$/)?.[1] ?? argument(start.detail, "query") ?? "docs"}”`;
  if (tool === "browser_inspect") return "Opened its page in a browser";
  if (tool === "browser_code") return "Tested its page in a browser";
  if (tool === "memory_search") return `Searched memory for “${argument(start.detail, "query") ?? "past decisions"}”`;
  if (tool === "memory_save") return "Saved a note to memory";
  if (tool === "verify_workspace") return "Ran the tests";
  const path = argument(start.detail, "path") ?? argument(start.detail, "filePath");
  if (WRITE_TOOLS.has(tool)) return `${tool === "write" ? "Wrote" : "Edited"} ${path ?? "a file"}`;
  if (tool === "read") return `Read ${path ?? "a file"}`;
  if (tool === "grep_files" || tool === "find_files") return "Searched the code";
  if (tool === "inspect_diff") return "Reviewed its own changes";
  return tool.replaceAll("_", " ");
}

function kindOf(tool: string): StepKind {
  if (PARTNER_TOOLS.has(tool)) return "partner";
  if (WRITE_TOOLS.has(tool)) return "write";
  if (READ_TOOLS.has(tool)) return "read";
  if (tool === "verify_workspace") return "check";
  return tool === "bash" ? "run" : "other";
}

function exitCode(event?: EventLike): number {
  if (!event?.payloadJson) return 0;
  try { return Number((JSON.parse(event.payloadJson) as { exitCode?: number }).exitCode ?? 0); } catch { return 0; }
}

export function toLane(run: RunLike | null, events: readonly EventLike[]): Lane | null {
  if (!run) return null;
  const sorted = [...events].sort((a, b) => a.seq - b.seq);
  const began = sorted.find(e => e.kind === "lifecycle" && e.title.startsWith("Pi agent started"));
  const origin = began?.timestamp ?? null;
  const at = (event: EventLike) => Math.max(0, event.timestamp - (origin ?? event.timestamp));
  const steps: Step[] = [];
  const notes: Lane["notes"] = [];
  const open: Array<{ tool: string; start: EventLike; result?: EventLike }> = [];
  let codingEnd: number | null = null;
  let gradedAt: number | null = null;

  for (const event of sorted) {
    if (event.title.startsWith("Supermemory archive indexed") || event.title === "Supermemory previous-run recall verified") {
      steps.push({ start: at(event), end: at(event), kind: "partner", label: "Loaded earlier team notes", detail: event.detail, failed: false });
    } else if (event.kind === "tool_start") {
      open.push({ tool: event.toolName ?? "tool", start: event });
    } else if (event.kind === "tool_end") {
      const index = open.findIndex(call => call.tool === event.toolName);
      if (index < 0) continue;
      const [call] = open.splice(index, 1);
      steps.push({
        start: at(call.start), end: at(event), kind: kindOf(call.tool),
        label: describe(call.tool, call.start, call.result), detail: call.result?.detail ?? "",
        failed: / failed$/.test(event.title) || / error$/.test(call.result?.title ?? "") || exitCode(call.result) !== 0,
      });
    } else if (event.kind === "eval") {
      if (event.title.startsWith("Running verification")) codingEnd = at(event);
      else if (codingEnd !== null) gradedAt = at(event);
    } else if (event.kind === "thought" && event.detail && event.title.startsWith("Model turn")) {
      notes.push({ at: at(event), text: event.detail });
    } else if (event.toolName) {
      const call = open.find(item => item.tool === event.toolName && !item.result);
      if (call) call.result = event;
    }
  }
  // A call without an end is still in progress.
  for (const call of open) steps.push({
    start: at(call.start), end: at(call.start), kind: kindOf(call.tool), label: describe(call.tool, call.start, call.result), detail: call.result?.detail ?? "", failed: false,
  });
  steps.sort((a, b) => a.start - b.start);
  const evaluation = run.status === "completed" && hasCompleteGrade(run.evaluation) ? run.evaluation : null;
  return {
    status: run.status, model: run.modelLabel, tools: run.enabledModules, steps, notes, origin, codingEnd, gradedAt,
    elapsedMs: run.metrics.elapsedMs, toolCalls: run.metrics.toolCalls, costUsd: run.metrics.estimatedCostUsd,
    grade: evaluation && {
      passed: evaluation.passedChecks, total: evaluation.totalChecks, version: evaluation.evaluatorVersion,
      checks: evaluation.checks.map(({ name, passed, detail }) => ({ name, passed, detail })),
    },
    error: run.errorMessage,
  };
}

export const isActive = (lane: Lane | null) => !!lane && ["queued", "provisioning", "running", "grading"].includes(lane.status);
/** End of everything that should be drawn for a finished lane. */
export const laneEnd = (lane: Lane) => Math.max(lane.gradedAt ?? 0, lane.codingEnd ?? 0, lane.steps.at(-1)?.end ?? 0, lane.elapsedMs);

export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
export const dollars = (usd: number | null | undefined) => usd == null ? "–" : `$${usd.toFixed(4)}`;

function change(a: number, b: number, more: string, less: string, verb: string): string | null {
  if (!(a > 0) || !(b > 0)) return null;
  const ratio = b / a;
  if (ratio >= 1.95) return `${verb} ${ratio.toFixed(1)}× as ${more === "longer" ? "long" : "much"}`;
  const percent = Math.round(Math.abs(1 - ratio) * 100);
  return percent < 3 ? null : `${verb} ${percent}% ${ratio > 1 ? more : less}`;
}

export interface Verdict { headline: string; cost: string | null; settled: boolean }

/** What this one pair of runs shows, stated from recorded numbers only. */
export function verdict(a: Lane | null, b: Lane | null): Verdict {
  if (!a || !b || isActive(a) || isActive(b)) return { headline: "", cost: null, settled: false };
  if (!a.grade || !b.grade || a.grade.version !== b.grade.version || a.grade.total !== b.grade.total) {
    return { headline: "One of the agents didn’t get a full grade, so there is no result.", cost: null, settled: true };
  }
  const extra = b.tools.filter(tool => !a.tools.includes(tool));
  const single = extra.length === 1 && a.tools.every(tool => b.tools.includes(tool)) && a.model === b.model;
  const who = single ? `With ${toolInline(extra[0])}, the agent` : "Agent B";
  const gap = b.grade.passed - a.grade.passed;
  const count = `${Math.abs(gap)} ${gap > 0 ? "more" : "fewer"} check${Math.abs(gap) === 1 ? "" : "s"}`;
  const time = change(a.elapsedMs, b.elapsedMs, "longer", "less time", "took");
  const spend = a.costUsd != null && b.costUsd != null ? change(a.costUsd, b.costUsd, "more", "less", "cost") : null;
  const tradeoff = [time, spend].filter(Boolean).join(" and ");
  if (gap !== 0) return { headline: `${who} passed ${count}.`, cost: tradeoff ? `It ${tradeoff}.` : null, settled: true };
  const same = a.grade.passed === a.grade.total ? "Both passed every check." : `Both passed ${a.grade.passed} of ${a.grade.total} checks.`;
  return { headline: tradeoff ? `${same} ${who} ${tradeoff}.` : `${same} There was no clear difference.`, cost: null, settled: true };
}

/** Which agent passed more checks. */
export function answerOf(a: Lane | null, b: Lane | null): "a" | "b" | "same" {
  const gap = (b?.grade?.passed ?? 0) - (a?.grade?.passed ?? 0);
  return gap > 0 ? "b" : gap < 0 ? "a" : "same";
}
