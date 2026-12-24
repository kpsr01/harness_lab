import { describe, expect, it } from "vitest";
import { attachPublicEvidence, collectPublicEvidence, type PublicEvidenceRun } from "@/lib/partners/public-evidence";
import { getPartnerReadinessList } from "@/lib/partners/readiness";

function demo(overrides: Partial<PublicEvidenceRun> = {}): PublicEvidenceRun {
  return {
    experiment: { _id: "public-example", taskSlug: "seeded", runMode: "live", status: "completed", createdAt: 1 },
    baselineRun: null,
    challengerRun: { status: "completed", sandboxBackend: "daytona", sandboxId: "secret-id", completedAt: 100 },
    baselineEvents: [],
    challengerEvents: [
      { kind: "thought", title: "Firecrawl scraped private-token", toolName: "docs_fetch", timestamp: 1 },
      { kind: "tool_start", title: "Firecrawl scraped private-token", toolName: "docs_fetch", timestamp: 2 },
      { kind: "docs", title: "Firecrawl scraped https://docs.example?token=secret", toolName: "docs_fetch", timestamp: 3 },
      { kind: "docs", title: "Firecrawl search error", toolName: "docs_search", timestamp: 4 },
      { kind: "lifecycle", title: "Mastra paired workflow completed", timestamp: 100 },
    ],
    ...overrides,
  };
}
describe("public partner evidence", () => {
  it("counts only worker event outcomes, reports latest failure rather than hiding it, and omits raw metadata", () => {
    const evidence = attachPublicEvidence(getPartnerReadinessList(), collectPublicEvidence([demo()], 101), 1, true);
    const firecrawl = evidence.find(p => p.id === "firecrawl")!.evidence!;
    expect(firecrawl).toMatchObject({ status: "failed", observedAt: 4, successes: 1, failures: 1, experimentId: "public-example" });
    expect(evidence.find(p => p.id === "daytona")!.evidence!.status).toBe("observed");
    expect(evidence.find(p => p.id === "mastra")!.evidence!.status).toBe("observed");
    expect(evidence.find(p => p.id === "convex")!.evidence!.status).toBe("observed");
    expect(JSON.stringify(evidence)).not.toContain("secret");
    expect(JSON.stringify(evidence)).not.toContain("docs.example");
  });
  it("excludes custom and replay runs even if supplied by mistake, and does not guess from readiness", () => {
    const replay = demo({ experiment: { ...demo().experiment, runMode: "replay" } });
    const custom = demo({ experiment: { ...demo().experiment, _id: "private", taskSlug: "custom-secret" } });
    const observations = collectPublicEvidence([replay, custom]);
    expect(observations).toEqual([]);
    expect(attachPublicEvidence(getPartnerReadinessList(), observations, 0, false).every(p => p.evidence?.status === "untested")).toBe(true);
  });
});
