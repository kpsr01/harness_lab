import { afterEach, describe, expect, it, vi } from "vitest";
import { buildComparisonDebrief, makeModelBrief, validateAiDebrief, type DebriefState } from "../src/lib/analysis/comparison-debrief";
import { generateAiDebrief } from "../src/lib/analysis/generate-debrief";

const fixtures = (): DebriefState => {
  const run = (checks: number, modules: string[]) => ({
    status: "completed", modelLabel: "haiku", sandboxBackend: "daytona", enabledModules: modules,
    evaluation: {passedChecks: checks, totalChecks: 6, evaluatorVersion: "v1", score: checks / 6, passed: checks === 6},
    metrics: {elapsedMs: 12_000, modelCalls: 2, toolCalls: 3, inputTokens: null, outputTokens: null, cachedTokens: null, reasoningTokens: null, estimatedCostUsd: null},
  });
  return {
    experiment: {status: "completed", changedVariables: [], multiVariableWarning: true, runMode: "live"},
    baselineRun: run(0, []), challengerRun: run(6, ["firecrawl_docs"]),
    baselineEvents: [{_id: "secret-event-id", seq: 7, kind: "thought", title: "SECRET_TEST_VALUE"}],
    challengerEvents: [{_id: "real-doc-id", seq: 8, kind: "docs", title: "Firecrawl scraped https://private.example/keys?token=SECRET_TEST_VALUE"}],
  };
};
const modelResult = {
  headline: "Challenger passed more checks",
  observations: [{id: "doc", interpretation: "The documentation response offers evidence about what was actually exercised."}],
  nextTrialId: "isolate-firecrawl_docs",
  rationale: "A controlled repeat would better isolate the mechanism.",
};
describe("grounded comparison debrief", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("preserves evidence references and explicit caveats without raw private content", () => {
    const report = buildComparisonDebrief(fixtures())!;
    expect(report.headline).toContain("Challenger");
    expect(report.caveat).toContain("Several settings changed");
    expect(report.observations.find(o => o.id === "doc")?.evidence).toEqual([{id: "real-doc-id", role: "challenger", seq: 8}]);
    expect(report.observations.find(o => o.id === "cost")?.fact).toContain("not reported");
    const brief = makeModelBrief(report);
    expect(brief).not.toMatch(/SECRET_TEST_VALUE|private\.example|secret-event-id|real-doc-id/);
  });
  it("does not declare a winner if runs were ungraded or used different evaluators", () => {
    const state = fixtures(); state.challengerRun!.evaluation!.evaluatorVersion = "different";
    expect(buildComparisonDebrief(state)?.headline).toContain("not directly comparable");
    state.experiment.status = "running";
    expect(buildComparisonDebrief(state)).toBeNull();
  });
  it("rejects invalid evidence ids and causal or numeric prose", () => {
    const report = buildComparisonDebrief(fixtures())!;
    expect(validateAiDebrief(modelResult, report)).not.toBeNull();
    expect(validateAiDebrief({...modelResult, observations: [{id: "made-up", interpretation: "A finding."}]}, report)).toBeNull();
    expect(validateAiDebrief({...modelResult, headline: "Browser caused the improvement"}, report)).toBeNull();
    expect(validateAiDebrief({...modelResult, headline: "Faster by 100 seconds"}, report)).toBeNull();
  });
  it("calls the model once with a bounded body and no raw trace; fallback when provider errors", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "not-a-real-key");
    const report = buildComparisonDebrief(fixtures())!;
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const payload = JSON.parse(String(init?.body));
      expect(payload.max_tokens).toBe(640);
      expect(payload.tool_choice).toEqual({type:"tool",name:"submit_debrief"});
      expect(payload.messages[0].content).not.toMatch(/private\.example|SECRET_TEST_VALUE|secret-event-id/);
      return Response.json({content: [{type: "tool_use", name: "submit_debrief", input: modelResult}]});
    });
    await expect(generateAiDebrief(report, fetchMock as typeof fetch)).resolves.toEqual(modelResult);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const fenced=vi.fn(async()=>Response.json({content:[{type:"text",text:"```json\n"+JSON.stringify(modelResult)+"\n```"}]}));
    await expect(generateAiDebrief(report,fenced as typeof fetch)).resolves.toEqual(modelResult);
    const failed = vi.fn(async () => new Response("unavailable", {status: 503}));
    await expect(generateAiDebrief(report, failed as typeof fetch)).resolves.toBeNull();
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
