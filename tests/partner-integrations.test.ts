import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { inspectUrlWithAnchorBrowser } from "@/lib/partners/anchorbrowser";
import { InstaboxSandboxSession } from "@/lib/partners/instabox";
import { executeMastraPairedRace } from "@/lib/partners/mastra";
import { getPartnerReadinessList } from "@/lib/partners/readiness";
import { redactSensitiveText } from "@/lib/partners/sentry";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Anchor Browser documented direct CDP session flow", () => {
  const endpoint = "wss://connect.anchorbrowser.io/?sessionId=private-capability";
  const snapshot = { title: "Example", interactiveElements: [{ text: "High", clipped: true }] };
  function setup(cdpUrl = endpoint) {
    vi.stubEnv("ANCHORBROWSER_API_KEY", "test-credential");
    const page = {
      on: vi.fn(),
      setViewportSize: vi.fn().mockResolvedValue(undefined),
      goto: vi.fn().mockResolvedValue({ ok: () => true, status: () => 200 }),
      evaluate: vi.fn().mockResolvedValue(snapshot),
    };
    const close = vi.fn().mockResolvedValue(undefined);
    const browser = { close, contexts: () => [{ setDefaultTimeout: vi.fn(), pages: () => [page] }] };
    const connect = vi.spyOn(chromium, "connectOverCDP").mockResolvedValue(browser as unknown as Browser);
    const mockFetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ data: { id: "session-1", cdp_url: cdpUrl } }))
      .mockResolvedValueOnce(Response.json({ data: { status: "done" } }));
    vi.stubGlobal("fetch", mockFetch);
    return { page, close, connect, mockFetch };
  }

  it("uses a real CDP endpoint, read-only DOM inspection and deletes the session", async () => {
    const {page, close, connect, mockFetch} = setup();
    const result = await inspectUrlWithAnchorBrowser({
      url: "https://example.org/api/preview/42?token=private",
      task: "inspect CSS",
      viewportWidth: 390, viewportHeight: 844,
    });
    expect(result.url).toBe("https://example.org/api/preview/42");
    expect(JSON.parse(result.summary)).toMatchObject(snapshot);
    expect(JSON.stringify(result)).not.toContain("private-capability");
    expect(JSON.stringify(result)).not.toContain("session-1");
    expect(mockFetch.mock.calls[0][0]).toBe("https://api.anchorbrowser.io/v1/sessions");
    expect(connect).toHaveBeenCalledWith(endpoint, { timeout: 20_000 });
    expect(page.goto).toHaveBeenCalledWith("https://example.org/api/preview/42?token=private", expect.anything());
    expect(page.setViewportSize).toHaveBeenCalledWith({width:390,height:844});
    expect(page.evaluate.mock.calls[0][0].toString()).toContain("getComputedStyle");
    expect(page.evaluate.mock.calls[0][0].toString()).not.toContain("inspect CSS");
    expect(mockFetch.mock.calls[1][0]).toContain("/sessions/session-1");
    expect(mockFetch.mock.calls[1][1].method).toBe("DELETE");
    expect(close).toHaveBeenCalled();
    expect(mockFetch.mock.calls).toHaveLength(2);
  });

  it("cleans up and never exposes raw Playwright errors", async () => {
    const {page, close, mockFetch} = setup();
    page.goto.mockRejectedValue(new Error("private-capability at https://example.org/preview?token=private"));
    await expect(inspectUrlWithAnchorBrowser({url:"https://example.org/preview",task:"inspect"}))
      .rejects.toThrow(/^Anchor Browser page inspection failed\.$/);
    expect(mockFetch.mock.calls[1][1].method).toBe("DELETE");
    expect(close).toHaveBeenCalled();
  });

  it("rejects a non-Anchor websocket and still ends the allocated session", async () => {
    const {connect, mockFetch} = setup("wss://untrusted.example.com/?secret=private");
    await expect(inspectUrlWithAnchorBrowser({url:"https://example.org/preview",task:"inspect"}))
      .rejects.toThrow("CDP connection failed");
    expect(connect).not.toHaveBeenCalled();
    expect(mockFetch.mock.calls[1][1].method).toBe("DELETE");
  });

  it("does not retry a denied session; reports a known account restriction", async () => {
    const {connect, mockFetch} = setup();
    mockFetch.mockReset().mockResolvedValue(Response.json({ error: "User is locked" }, {status:403}));
    await expect(inspectUrlWithAnchorBrowser({url:"https://example.org/preview",task:"inspect"}))
      .rejects.toThrow("session creation failed (HTTP 403). Account is locked.");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(connect).not.toHaveBeenCalled();
  });
});

describe("InstaBox machine API contract", () => {
  it("provisions a credential-free VM, writes the seed, executes and deletes it", async () => {
    vi.stubEnv("INSTABOX_API_KEY", "test-credential");
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "insta-test-"));
    const workspace = "/data/home/harness-workspace";
    await fs.writeFile(path.join(root, "index.js"), "console.log('fixture');");
    await fs.writeFile(path.join(root, ".env"), "test-secret");
    const requests: { url: string; init: RequestInit }[] = [];
    const mockFetch = vi.fn(async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      if (url.endsWith("/machines")) return Response.json({ id: "op", machineId: "machine-1", state: "queued" });
      if (init.method === "GET" && url.endsWith("machine-1")) return Response.json({ state: "running", runtime: { ready: true } });
      if (url.endsWith("/exec")) return Response.json({ exitCode: 0, stdout: "ok", stderr: "", timedOut: false });
      if (url.includes("/files?") && init.method === "PUT") return Response.json({ created: true });
      if (url.includes("/files?") && init.method === "GET") return Response.json({ path: workspace + "/index.js", type: "file", size: 21 });
      if (url.includes("/files/content?")) return new Response("console.log('fixture');");
      if (init.method === "DELETE") return Response.json({ state: "queued" }, { status: 202 });
      throw new Error("Unplanned mock request");
    });
    vi.stubGlobal("fetch", mockFetch);
    try {
      const vm = await InstaboxSandboxSession.create({
        experimentId: "exp", role: "baseline", sourceWorkspaceDir: root,
        blockOutbound: true,
      });
      const create = JSON.parse(String(requests[0].init.body));
      expect(create.deleteAfterSeconds).toBe(600);
      expect(create.vault).toBe(false);
      expect(create.secrets).toEqual([]);
      expect(create.networkPolicy.outbound).toBe("restricted");
      expect(requests.some((r) => r.url.includes(".env"))).toBe(false);
      expect(await vm.readFile("index.js")).toContain("fixture");
      await expect(vm.readFile("../escape")).rejects.toThrow("outside");
      expect((await vm.exec("node index.js", 5000)).exitCode).toBe(0);
      const exec = requests.findLast((r) => r.url.endsWith("/exec"))!;
      expect(JSON.parse(String(exec.init.body))).toMatchObject({ cmd: "node index.js", cwd: workspace, timeoutSeconds: 5 });
      await vm.destroy();
      expect(requests.at(-1)?.init.headers).toMatchObject({ "X-Confirm-Delete": "machine-1" });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});

describe("Mastra actual paired workflow", () => {
  it("dispatches both lanes and compares their independently returned metrics", async () => {
    const metrics = {
      elapsedMs: 1500, modelCalls: 1, toolCalls: 2, inputTokens: 100,
      outputTokens: 50, cachedTokens: null, reasoningTokens: null, estimatedCostUsd: 0.001,
    };
    const evalResult = { passed: true, score: 1, totalChecks: 1, passedChecks: 1,
      checks: [], summary: "fixture", evaluatorVersion: "fixture@1" };
    const both: string[] = [];
    let resolve!: () => void;
    const startedBoth = new Promise<void>((done) => { resolve = done; });
    const dispatch = async (role: string, elapsedMs: number) => {
      both.push(role);
      if (both.length === 2) resolve();
      await startedBoth;
      return { metrics: { ...metrics, elapsedMs }, evaluation: evalResult, failed: false };
    };
    const result = await executeMastraPairedRace({
      baseline: () => dispatch("baseline", 1500),
      challenger: () => dispatch("challenger", 900),
      multiVariableWarning: false,
    });
    expect(both.sort()).toEqual(["baseline", "challenger"]);
    expect(result.synthesis.winner).toBe("challenger");
    expect(result.synthesis.deltas.elapsedMsDelta).toBe(-600);
  }, 15000);
});

describe("Honest readiness and secret redaction", () => {
  it("does not infer live success from configured credentials", () => {
    vi.stubEnv("SUPERMEMORY_API_KEY", "credential");
    const status = getPartnerReadinessList().find((p) => p.id === "supermemory");
    expect(status?.mode).toBe("configured");
    expect(status?.evidence?.status).toBe("untested");
  });
  it("redacts exact environment secrets and preview query parameters", () => {
    vi.stubEnv("DAYTONA_API_KEY", "literal-session-secret-123");
    const result = redactSensitiveText("bad literal-session-secret-123 https://example.org/preview/123?token=abcef12");
    expect(result).not.toContain("literal-session-secret");
    expect(result).not.toContain("abcef12");
  });
});

describe("WorkOS hosted operator authorization", () => {
  const redirect = "https://lab.example.org/api/auth/workos/callback";
  async function begin() {
    vi.stubEnv("HARNESS_LAB_ACCESS_TOKEN", "fake-operator-token-at-least-32-characters");
    vi.stubEnv("WORKOS_API_KEY", "test-workos-api-key");
    vi.stubEnv("WORKOS_CLIENT_ID", "client_example");
    vi.stubEnv("WORKOS_REDIRECT_URI", redirect);
    vi.stubEnv("WORKOS_OPERATOR_USER_IDS", "user_ALLOWED");
    const { startWorkOSLogin, finishWorkOSLogin } = await import("@/lib/partners/workos");
    const start = startWorkOSLogin(new Request("https://lab.example.org/api/auth/workos/login"));
    expect(start.status).toBe(303);
    const authUrl = new URL(start.headers.get("location")!);
    expect(authUrl.origin).toBe("https://api.workos.com");
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("provider")).toBe("authkit");
    const cookie = start.cookies.get("harness_workos_state")!;
    const state = authUrl.searchParams.get("state")!;
    return { finishWorkOSLogin, cookie, state };
  }

  it("only grants an operator session for an explicitly authorized authenticated user", async () => {
    const { finishWorkOSLogin, cookie, state } = await begin();
    const mock = vi.fn().mockResolvedValue(Response.json({
      user: { id: "user_ALLOWED" }, access_token: "not-for-browser", refresh_token: "not-for-browser",
    }));
    vi.stubGlobal("fetch", mock);
    const result = await finishWorkOSLogin(new Request(`${redirect}?code=external-code&state=${state}`, {
      headers: { Cookie: `${cookie.name}=${cookie.value}` },
    }));
    expect(result.status).toBe(303);
    expect(result.headers.get("location")).toBe("https://lab.example.org/");
    expect(result.cookies.get("harness_operator_session")?.value).toBeTruthy();
    expect(result.cookies.get("harness_workos_state")?.value).toBe("");
    expect(JSON.parse(mock.mock.calls[0][1].body)).toMatchObject({
      code: "external-code", grant_type: "authorization_code",
    });
    expect(result.headers.get("set-cookie")).not.toContain("not-for-browser");
  });

  it("rejects forged state before provider calls and denies unlisted identities", async () => {
    const { finishWorkOSLogin, cookie, state } = await begin();
    const mock = vi.fn().mockResolvedValue(Response.json({ user: { id: "user_UNKNOWN" } }));
    vi.stubGlobal("fetch", mock);
    const headers = { Cookie: `${cookie.name}=${cookie.value}` };
    const forged = await finishWorkOSLogin(new Request(`${redirect}?code=external-code&state=bad-state`, { headers }));
    expect(forged.status).toBe(400);
    expect(mock).not.toHaveBeenCalled();
    const denied = await finishWorkOSLogin(new Request(`${redirect}?code=external-code&state=${state}`, { headers }));
    expect(denied.status).toBe(403);
    expect(denied.cookies.get("harness_operator_session")).toBeUndefined();
  });
});
