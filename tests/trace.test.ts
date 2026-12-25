import { describe, expect, it } from "vitest";
import { buildFlow } from "@/lib/trace/flow";
import { answerOf, toLane, verdict, type EventLike, type Lane, type RunLike } from "@/lib/trace/lane";

const T = 1_800_000_000_000;
let seq = 0;
const event = (at: number, kind: string, title: string, extra: Partial<EventLike> = {}): EventLike => ({ seq: ++seq, timestamp: T + at, kind, title, detail: "", ...extra });
function run(passed: boolean[], extra: Partial<RunLike> = {}): RunLike {
  const checks = passed.map((ok, i) => ({ id: `c${i}`, name: `Check ${i}`, category: "functional" as const, passed: ok, durationMs: 1, detail: ok ? "" : "expected 2, got 5" }));
  return {
    status: "completed", modelLabel: "anthropic/claude-haiku-5-5", enabledModules: [], metrics: { elapsedMs: 10_000, toolCalls: 2, estimatedCostUsd: 0.002 },
    evaluation: { passed: passed.every(Boolean), score: 1, totalChecks: passed.length, passedChecks: passed.filter(Boolean).length, evaluatorVersion: "g@1", summary: "", checks },
    ...extra,
  };
}
const events = () => [
  event(-2000, "lifecycle", "daytona sandbox provisioned"),
  event(0, "lifecycle", "Pi agent started (sequential, 6 tools)"),
  event(1000, "tool_start", "call docs_fetch", { toolName: "docs_fetch", detail: '{"url":"https://buildbreak.sh/"}' }),
  event(1900, "docs", "Firecrawl scraped https://buildbreak.sh/", { toolName: "docs_fetch" }),
  event(2000, "tool_end", "docs_fetch ok", { toolName: "docs_fetch" }),
  event(3000, "tool_start", "call bash", { toolName: "bash", detail: '{"command":"npm test"}' }),
  event(3400, "terminal", "$ npm test", { toolName: "bash", payloadJson: '{"exitCode":1}' }),
  event(3500, "tool_end", "bash ok", { toolName: "bash" }),
  event(10_100, "eval", "Running verification (g@1)"),
  event(12_000, "eval", "Verification FAILED (1/2)"),
];
const lane = (passed: boolean[], extra: Partial<RunLike> = {}) => toLane(run(passed, extra), events())!;

describe("reading a run", () => {
  it("measures every step from the moment the agent started", () => {
    const made = lane([true, false]);
    expect(made.origin).toBe(T);
    expect(made.steps.map(({ start, end, kind, label }) => ({ start, end, kind, label }))).toEqual([
      { start: 1000, end: 2000, kind: "partner", label: "Read buildbreak.sh" },
      { start: 3000, end: 3500, kind: "run", label: "npm test" },
    ]);
    expect(made.codingEnd).toBe(10_100);
  });
  it("marks a non-zero exit as failed even when the tool call itself returned", () => {
    expect(lane([true]).steps.map(step => step.failed)).toEqual([false, true]);
  });
  it("shows no grade when the grader itself broke", () => {
    const broken = run([false]);
    broken.evaluation!.checks[0].id = "grader-error";
    expect(toLane(broken, events())!.grade).toBeNull();
  });
  it("keeps a call open while it is still running", () => {
    const made = toLane(run([], { status: "running", evaluation: undefined }), events().slice(0, 6))!;
    expect(made.steps).toHaveLength(2);
    expect(made.codingEnd).toBeNull();
  });
});

describe("the verdict", () => {
  const plain = (passed: boolean[], elapsedMs = 10_000, cost: number | null = 0.002) => lane(passed, { metrics: { elapsedMs, toolCalls: 1, estimatedCostUsd: cost } });
  const docs = (passed: boolean[], elapsedMs = 10_000, cost: number | null = 0.002) => lane(passed, { enabledModules: ["firecrawl_docs"], metrics: { elapsedMs, toolCalls: 1, estimatedCostUsd: cost } });
  it("states what a win cost", () => {
    expect(verdict(plain([true, false]), docs([true, true], 30_000, 0.004))).toMatchObject({ headline: "With live docs, the agent passed 1 more check.", cost: "It took 3.0× as long and cost 2.0× as much." });
  });
  it("says so when the tool made things worse", () => {
    expect(verdict(plain([true, true]), docs([true, false])).headline).toBe("With live docs, the agent passed 1 fewer check.");
    expect(answerOf(plain([true, true]), docs([true, false]))).toBe("a");
  });
  it("credits speed only next to the equal score", () => {
    expect(verdict(plain([true]), docs([true], 4000)).headline).toBe("Both passed every check. With live docs, the agent took 60% less time.");
  });
  it("gives no result across different graders or models without naming a tool", () => {
    const other = docs([true]);
    other.grade!.version = "g@2";
    expect(verdict(plain([true]), other).headline).toContain("no result");
    expect(verdict(plain([true, false]), { ...docs([true, true]), model: "other" }).headline).toBe("Agent B passed 1 more check.");
  });
});

describe("the smoke", () => {
  const draw = (made: Lane) => buildFlow({ lane: made, count: made.grade!.total, width: 800, height: 120, scale: 0.06 });
  it("draws one line per check and breaks up only the failed ones", () => {
    const flow = draw(lane([true, false, true]));
    expect(flow.lines.map(line => line.passed)).toEqual([true, false, true]);
    expect(flow.bodies).toHaveLength(2);
    expect(flow.gradeX).toBeCloseTo(10_100 * 0.06 + 6);
  });
  it("never leaves the frame or produces a broken path", () => {
    for (const line of draw(lane([true, false, true, true, false, true, true, true, true, true, true])).lines) {
      expect(line.path).not.toContain("NaN");
      for (const [, y] of line.path.slice(1).split("L").map(point => point.split(" ").map(Number))) { expect(y).toBeGreaterThanOrEqual(4); expect(y).toBeLessThanOrEqual(116); }
    }
  });
});
