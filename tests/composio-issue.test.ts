import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPOSIO_ENV, importGitHubIssue, isComposioConfigured } from "@/lib/partners/composio";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function configure() {
  vi.stubEnv(COMPOSIO_ENV[0], "mock-key");
  vi.stubEnv(COMPOSIO_ENV[1], "ca_mock");
  vi.stubEnv(COMPOSIO_ENV[2], "operator");
  vi.stubEnv(COMPOSIO_ENV[3], "org/repo");
}
const url = "https://github.com/org/repo/issues/42";
describe("Composio read-only issue intake (mocked, no live calls)", () => {
  it("uses fixed proxy and connected account, GETs only the allowlisted issue", async () => {
    configure();
    const fetch = vi.fn().mockResolvedValue(Response.json({ status: 200, data: { number: 42, html_url: url, title: "A failed test", body: "Reproduce the error", user: { email: "private" } } }));
    vi.stubGlobal("fetch", fetch);
    expect(isComposioConfigured()).toBe(true);
    const issue = await importGitHubIssue(url);
    expect(issue).toEqual({ body: "Reproduce the error", title: "A failed test", repository: "org/repo", sourceUrl: url, truncated: false });
    expect(fetch.mock.calls[0][0]).toBe("https://backend.composio.dev/api/v3.1/tools/execute/proxy");
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ connected_account_id: "ca_mock", user_id: "operator", method: "GET", endpoint: "https://api.github.com/repos/org/repo/issues/42" });
    expect(fetch.mock.calls[0][1].redirect).toBe("error");
  });
  it("rejects arbitrary hosts, API paths, non-allowlisted repos and ambiguous URLs before any network request", async () => {
    configure();
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    for (const bad of ["https://github.com.evil/org/repo/issues/42","https://github.com/org/other/issues/42", url+"?x=1", "https://github.com/org/repo/pull/42","http://github.com/org/repo/issues/42","https://github.com/org/%2e%2e/issues/42"]) {
      await expect(importGitHubIssue(bad)).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a mismatched issue even if the proxy reports HTTP success", async () => {
    configure();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({status:200,data:{number:42,html_url:"https://github.com/org/other/issues/42",title:"bad",body:null}})));
    await expect(importGitHubIssue(url)).rejects.toThrow("mismatched");
  });
});
