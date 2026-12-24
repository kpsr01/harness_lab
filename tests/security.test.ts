import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBaselineHarness } from "@/lib/modules/registry";
import { validateHarness, validateLaunch } from "@/lib/security/launch-validation";
import { allowLocalBackend, isOperatorAuthenticated, makeSessionCookie, operatorSessionStatus, requireOperator, verifyOperatorToken, verifySessionCookie } from "@/lib/security/operator-session";
import { applyPreviewCsp, PREVIEW_HEADERS } from "@/lib/security/preview-csp";
import { requireWorkerToken } from "../convex/worker-auth";

const secret = "test-secret-token-abcdefgh1234567890";
const cookieName = "harness_operator_session";

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("HARNESS_LAB_ACCESS_TOKEN", secret);
  vi.stubEnv("HARNESS_LAB_WORKER_TOKEN", secret + "-worker");
  vi.stubEnv("HARNESS_LAB_ALLOW_LOCAL", "1");
  vi.stubEnv("ANTHROPIC_API_KEY", "fake-not-used");
  vi.stubEnv("DAYTONA_API_KEY", "fake-not-used");
});

afterEach(() => vi.unstubAllEnvs());

describe("production launch protection", () => {
  it("rejects unauthenticated and cross-origin launches and signs a bounded session", () => {
    const denied = requireOperator(new Request("https://example.test/api/experiments"));
    expect(denied?.status).toBe(401);
    expect(verifyOperatorToken(secret)).toBe(true);
    expect(verifyOperatorToken("wrong")).toBe(false);
    const value = makeSessionCookie();
    expect(verifySessionCookie(value)).toBe(true);
    expect(verifySessionCookie(value.slice(0, -1) + (value.endsWith("x") ? "y" : "x"))).toBe(false);
    const request = new Request("https://example.test/api/experiments", { headers: { cookie: `${cookieName}=${value}` } });
    expect(isOperatorAuthenticated(request)).toBe(true);
    expect(requireOperator(request)).toBeNull();
    expect(requireOperator(new Request("https://example.test/api/experiments", { headers: { cookie: `${cookieName}=${value}`, origin: "https://other.test" } }))?.status).toBe(403);
    expect(allowLocalBackend()).toBe(false);
  });
  it("fails closed when the operator secret is missing", () => {
    vi.stubEnv("HARNESS_LAB_ACCESS_TOKEN", "");
    expect(requireOperator(new Request("https://example.test/api/experiments"))?.status).toBe(503);
    expect(operatorSessionStatus(new Request("https://example.test")).configured).toBe(false);
  });
  it("rejects arbitrary provider addresses, over-budget work and local execution", () => {
    const baseline = createBaselineHarness();
    expect(() => validateHarness({ ...baseline, model: { ...baseline.model, baseUrl: "https://other.test" } })).toThrow();
    expect(() => validateHarness({ ...baseline, budgets: { ...baseline.budgets, maxCostUsd: 100 } })).toThrow();
    expect(() => validateLaunch({ taskSlug: "react-kanban-bugfix", sandboxBackend: "local-isolated", baseline, challenger: baseline })).toThrow(/Local shell/);
    const request = validateLaunch({ taskSlug: "react-kanban-bugfix", sandboxBackend: "daytona", baseline, challenger: baseline });
    expect(request.publishDemo).toBe(false);
    expect(() => validateLaunch({ taskSlug: "custom", sandboxBackend: "daytona", baseline, challenger: baseline, publishDemo: true, customTask: { title: "Private", instructions: "Private task" } })).toThrow(/cannot be published/);
  });
  it("requires a distinct configured worker secret at the database boundary", () => {
    expect(() => requireWorkerToken(undefined)).toThrow(/Unauthorized/);
    expect(() => requireWorkerToken(secret)).toThrow(/Unauthorized/);
    expect(() => requireWorkerToken(secret + "-worker")).not.toThrow();
    vi.stubEnv("HARNESS_LAB_WORKER_TOKEN", "");
    expect(() => requireWorkerToken(secret + "-worker")).toThrow(/Unauthorized/);
  });
});

describe("preview isolation", () => {
  it("uses sandbox CSP and inserts restrictive meta before generated markup", () => {
    expect(PREVIEW_HEADERS["Content-Security-Policy"]).toContain("sandbox allow-scripts");
    expect(PREVIEW_HEADERS["Content-Security-Policy"]).not.toContain("allow-same-origin");
    expect(PREVIEW_HEADERS["Referrer-Policy"]).toBe("no-referrer");
    const html = applyPreviewCsp('<!doctype html><script>alert(1)</script>');
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script>"));
    expect(html).toContain("connect-src 'none'");
  });
});
