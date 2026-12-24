import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { makeSessionCookie } from "@/lib/security/operator-session";
import { makeGuestCookie } from "@/lib/security/guest-session";
import type { AiDebrief, DebriefState } from "@/lib/analysis/comparison-debrief";

const mocks = vi.hoisted(() => ({
  row: null as null | {status: string; requestedAt: number; resultJson?: string},
  state: null as DebriefState | null,
  query: vi.fn(),
  mutation: vi.fn(),
  generate: vi.fn(),
}));
vi.mock("@/lib/worker/convex-client", () => ({
  createWorkerConvexClient: () => ({query: mocks.query, mutation: mocks.mutation}),
  getWorkerToken: () => "mock-worker",
}));
vi.mock("@/lib/analysis/generate-debrief", () => ({
  debriefProviderConfigured: () => true,
  generateAiDebrief: mocks.generate,
}));
import { POST } from "../src/app/api/experiments/[id]/debrief/route";

const params = {params: Promise.resolve({id:"experimentA"})};
const run = {
  status: "completed", modelLabel: "haiku", sandboxBackend: "daytona", enabledModules: [],
  metrics: {elapsedMs: 10, modelCalls: 2, toolCalls: 2, inputTokens: null, outputTokens: null, cachedTokens: null, reasoningTokens: null, estimatedCostUsd: null},
  evaluation: {passedChecks: 1, totalChecks: 1, evaluatorVersion: "v1", passed: true, score: 1},
};
const analysis: AiDebrief = {
  headline: "Comparable outcomes",
  observations: [{id:"correctness", interpretation:"Equal checks are useful but limited evidence."}],
  nextTrialId:"repeat", rationale:"Collect paired observations for variability.",
};
function request(mode: string, authenticated = false, token = "read-token", origin?: string) {
  return new Request("https://lab.test/api/experiments/experimentA/debrief", {
    method:"POST", headers: {"content-type":"application/json", ...(authenticated ? {cookie:`harness_operator_session=${makeSessionCookie()}`} : {}), ...(origin ? {origin} : {})},
    body: JSON.stringify({mode, readToken:token}),
  });
}

describe("debrief route claim and authorization", () => {
  beforeEach(() => {
    vi.stubEnv("HARNESS_LAB_ACCESS_TOKEN", "authorized-operator-token-at-least-32chars");
    vi.stubEnv("HARNESS_LAB_WORKER_TOKEN", "synthetic-worker-token-at-least-32chars");
    mocks.row = null;
    mocks.state = {experiment:{status:"completed", runMode:"live", changedVariables:[]}, baselineRun:run, challengerRun:run, baselineEvents:[], challengerEvents:[]};
    mocks.query.mockReset().mockImplementation(async (fn, args) => getFunctionName(fn).includes("getExperimentLiveState") ? (args.readToken === "read-token" ? mocks.state : null) : mocks.row);
    mocks.mutation.mockReset().mockImplementation(async (fn, args) => {
      if (getFunctionName(fn).includes("claim")) {
        if (mocks.row) return {claimed:false};
        mocks.row = {status:"pending", requestedAt:Date.now()};
        return {claimed:true};
      }
      mocks.row = {status: args.resultJson ? "ready" : "unavailable", requestedAt:Date.now(), resultJson: args.resultJson};
      return true;
    });
    mocks.generate.mockReset().mockResolvedValue(analysis);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("only permits explicit authenticated generation and verifies read capability before spending", async () => {
    expect((await POST(request("generate"),params)).status).toBe(401);
    expect((await POST(request("generate",true,"invalid"), params)).status).toBe(404);
    expect((await POST(request("generate",true,"read-token","https://evil.test"),params)).status).toBe(403);
    expect((await POST(request("cached"),params)).status).toBe(200);
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.mutation).not.toHaveBeenCalled();
  });
  it("allows a signed visitor to generate once without the operator credential", async () => {
    const visitor = new Request("https://lab.test/api/experiments/experimentA/debrief", {
      method:"POST",headers:{"content-type":"application/json",cookie:`harness_guest_session=${makeGuestCookie()}`},
      body:JSON.stringify({mode:"generate",readToken:"read-token"}),
    });
    expect((await POST(visitor,params)).status).toBe(200);
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });
  it("serves the cached result after one model call", async () => {
    const first = await POST(request("generate",true),params);
    expect(await first.json()).toEqual({mode:"ai",status:"ready",analysis});
    const second = await POST(request("generate",true),params);
    expect(await second.json()).toEqual({mode:"ai",status:"ready",analysis});
    expect(mocks.generate).toHaveBeenCalledTimes(1);
  });
  it("will not spend again after unavailable provider result; no replay or running experiment", async () => {
    mocks.generate.mockResolvedValue(null);
    expect(await (await POST(request("generate",true),params)).json()).toEqual({mode:"deterministic",status:"unavailable"});
    expect(await (await POST(request("generate",true),params)).json()).toEqual({mode:"deterministic",status:"unavailable"});
    expect(mocks.generate).toHaveBeenCalledTimes(1);
    mocks.state!.experiment.status = "running";
    expect((await POST(request("generate",true),params)).status).toBe(409);
  });
});
