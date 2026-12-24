import { describe, expect, it } from "vitest";
import { alignTraces, bucketTrace, suggestNextTrial, traceVerdict, type TraceEvent, type TraceRun } from "../src/lib/analysis/trace-xray";

const baseTime = 1766400000000;
const event = (seq: number, ms: number, kind: string, title: string, detail = "", toolName?: string, payloadJson?: string): TraceEvent => ({
  _id: String(seq) + kind + ms, seq, timestamp: baseTime + ms, kind, title, detail, toolName, payloadJson,
});
function run(passedChecks: number, modules: string[] = [], cost: number | null = .02, elapsedMs = 7000): TraceRun {
  return {
    status: "completed", startedAt: baseTime, completedAt: baseTime + elapsedMs,
    enabledModules: modules, metrics: { elapsedMs, estimatedCostUsd: cost },
    evaluation: { score: passedChecks / 6, passed: passedChecks === 6, passedChecks, totalChecks: 6, evaluatorVersion: "grader1", checks: [] },
  };
}

describe("trace X-Ray alignment and evidence", () => {
  it("keeps a shared clock, includes provisioning delay and lane finish, and doesn't imply causal evidence", () => {
    const a = run(0);
    const b = { ...run(6), startedAt: baseTime + 300, completedAt: baseTime + 8000 };
    const trace = alignTraces([event(1, 600, "lifecycle", "Start")], [event(1, 900, "docs", "Firecrawl scraped https://example.test/", "Spec (920 chars)")], a, b);
    expect(trace.startTime).toBe(baseTime);
    expect(trace.durationMs).toBe(8000);
    expect(trace.baseline.marks[0].offsetMs).toBe(600);
    expect(trace.challenger.marks[0].offsetMs).toBe(900);
    expect(trace.challenger.evidenceCount).toBe(1);
    expect(trace.baseline.evidenceCount).toBe(0);
    expect(bucketTrace(trace.challenger.marks, trace.durationMs).flatMap(b => b.marks)).toEqual(trace.challenger.marks);
  });
  it("does not treat provider configuration, zero results or provider errors as positive responses", () => {
    const trace = alignTraces([], [
      event(1, 100, "memory", "Supermemory search (0 hits)"),
      event(2, 200, "memory", "Supermemory saved note"),
      event(3, 300, "docs", "Firecrawl search: docs", "0 results retrieved"),
      event(4, 400, "browser", "Anchor Browser error", "401"),
      event(5, 450, "tool_end", "browser_inspect failed"),
      event(6, 700, "memory", "Supermemory search (3 hits)"),
      event(7, 750, "terminal", "$ npm test", "assertion failure", "bash", '{"exitCode":1}'),
      event(8, 800, "docs", "Firecrawl search: error documentation", "2 results retrieved"),
      event(9, 850, "browser", "Anchor Browser: https://example.test/error", "Response inspection"),
    ]);
    expect(trace.challenger.evidenceCount).toBe(3);
    expect(trace.challenger.errorCount).toBe(3);
  });
  it("only marks three consecutive identical complete argument signatures and resets on changes", () => {
    const trace = alignTraces([
      event(1, 200, "tool_start", "call read", '{"path":"a"}', "read"),
      event(2, 300, "tool_start", "call read", '{"path":"a"}', "read"),
      event(3, 400, "tool_start", "call read", '{"path":"a"}', "read"),
      event(4, 500, "file_change", "edit a"),
      event(5, 600, "tool_start", "call read", '{"path":"a"}', "read"),
      event(6, 700, "tool_start", "call read", '{"bad"', "read"),
      event(7, 800, "tool_start", "call read", '{"bad"', "read"),
      event(8, 900, "tool_start", "call read", '{"bad"', "read"),
    ], []);
    expect(trace.baseline.repeatedCalls).toBe(1);
    expect(trace.baseline.marks.find(mark => mark.category === "repeat")?.event.seq).toBe(3);
  });
  it("preserves all events in density buckets and highlights errors rather than less informative marks", () => {
    const trace = alignTraces([event(1, 0, "lifecycle", "Start"), event(2, 0, "error", "Run failed")], []);
    const bucket = bucketTrace(trace.baseline.marks, trace.durationMs)[0];
    expect(bucket.category).toBe("error");
    expect(bucket.marks).toHaveLength(2);
  });
  it("recommends a single-variable addition supported by observed retrieval and scoring difference", () => {
    const a = run(0);
    const b = run(6, ["firecrawl_docs", "goal_mode", "parallel_tools"]);
    const trace = alignTraces([], [event(1, 2000, "docs", "Firecrawl scraped https://example.test/", "Spec (120 chars)")], a, b);
    expect(suggestNextTrial(trace, a, b, ["firecrawl_docs"])).toMatchObject({
      sourceRole: "baseline", moduleId: "firecrawl_docs", operation: "enable",
    });
    expect(suggestNextTrial(trace, a, b, [])).toBeNull();
  });
  it("doesn't rank unavailable/incomparable or unfinished verification, and avoids treating a latency/cost tradeoff as a winner", () => {
    const a = run(6, [], .01, 5000);
    const b = run(6, [], .02, 4000);
    expect(traceVerdict(a,b).winner).toBeNull();
    expect(traceVerdict(a, run(6, [], null, 1000)).winner).toBeNull();
    expect(traceVerdict(a, run(6, [], .005, 4500)).winner).toBe("challenger");
    expect(traceVerdict(a, { ...b, status: "failed" }).winner).toBeNull();
    expect(traceVerdict(a, { ...b, evaluation: { ...b.evaluation!, evaluatorVersion: "grader2" } }).winner).toBeNull();
    const trace = alignTraces([], [], a, b);
    expect(suggestNextTrial(trace, a, { ...b, status: "running" })).toBeNull();
  });
});
