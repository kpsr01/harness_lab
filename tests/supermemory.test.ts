import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const fake = vi.hoisted(() => ({
  add: vi.fn(),
  search: vi.fn(),
  get: vi.fn(),
}));
vi.mock("supermemory", () => ({
  default: class {
    add = fake.add;
    search = fake.search;
    documents = { get: fake.get };
  },
}));
import { createSupermemoryAdapter, seedProjectMemory, importPriorRunMemory } from "@/lib/partners/supermemory";

beforeEach(() => {
  vi.stubEnv("SUPERMEMORY_API_KEY", "test-key");
  vi.resetAllMocks();
});
afterEach(() => vi.unstubAllEnvs());

describe("Supermemory namespace-isolated archival memory", () => {
  it("seeds actual project archive and verifies its discoverability before reporting readiness", async () => {
    fake.add.mockResolvedValue({ id: "doc-1", status: "done" });
    fake.search.mockResolvedValue({ results: [{ id: "chunk-1", chunk: "history cap 50" }] });
    const result = await seedProjectMemory({
      namespace: "exp:one:challenger", notes: ["history cap 50"], metadata: { experimentId: "one" },
    });
    expect(result).toEqual({ id: "doc-1", indexed: true, noteCount: 1 });
    expect(fake.add.mock.calls[0][0]).toBe("exp:one:challenger");
    expect(fake.add.mock.calls[0][1]).toMatchObject({ taskType: "superrag", metadata: { source: "provided-project-session-archive" } });
    expect(fake.search.mock.calls[0][0]).toBe("exp:one:challenger");
  });

  it("does not silently interpret missing retrieval as warm memory", async () => {
    fake.add.mockResolvedValue({ id: "doc-1", status: "done" });
    fake.search.mockResolvedValue({ results: [] });
    await expect(seedProjectMemory({
      namespace: "exp:one:challenger", notes: ["history cap 50"], metadata: {},
    })).rejects.toThrow("no evidence");
  });

  it("only copies relevant source notes into an explicit fresh destination", async () => {
    fake.search
      .mockResolvedValueOnce({ results: [{ id: "chunk-1", chunk: "history cap 50", similarity: 0.95 }] })
      .mockResolvedValueOnce({ results: [{ id: "chunk-2", chunk: "history cap 50" }] });
    fake.add.mockResolvedValue({ id: "doc-2", status: "done" });
    const result = await importPriorRunMemory({
      namespace: "exp:two:challenger",
      authorizedSourceNamespace: "exp:one:challenger",
      sourceRunId: "run-1", query: "history cap",
    });
    expect(result.noteCount).toBe(1);
    expect(fake.search.mock.calls.map((call) => call[0])).toEqual(["exp:one:challenger", "exp:two:challenger"]);
    expect(fake.add.mock.calls[0][0]).toBe("exp:two:challenger");
    expect(fake.add.mock.calls[0][1].metadata.priorRunId).toBe("run-1");
    await expect(importPriorRunMemory({
      namespace: "exp:one:challenger", authorizedSourceNamespace: "exp:one:challenger",
      sourceRunId: "run-1", query: "history cap",
    })).rejects.toThrow("fresh");
  });

  it("does not accept an arbitrary path-like namespace", () => {
    expect(() => createSupermemoryAdapter("../another")).toThrow("Invalid");
  });
});

describe("prior session authorization and provenance", () => {
  const validSource = {
    experiment: { _id: "source1", publicDemo: false, status: "completed", runMode: "live", taskSlug: "first-task" },
    baselineRun: { _id: "base1", status: "completed", enabledModules: [] },
    challengerRun: { _id: "chal1", status: "completed", enabledModules: ["supermemory"] },
    memoryOps: [{ runId: "chal1", namespace: "exp:source1:challenger", operation: "write", provider: "supermemory", resultCount: 1 }],
  };
  const modules = { baseline: [], challenger: ["supermemory"] };

  it("only transfers memory of an authorized completed related same-role live run", async () => {
    const { selectPriorMemoryLanes } = await import("@/lib/partners/prior-memory");
    expect(selectPriorMemoryLanes(validSource, "first-task", modules)).toEqual({
      challenger: { namespace: "exp:source1:challenger", runId: "chal1", experimentId: "source1" },
    });
    expect(() => selectPriorMemoryLanes(null, "first-task", modules)).toThrow("authorized");
    expect(() => selectPriorMemoryLanes({ ...validSource, experiment: { ...validSource.experiment, publicDemo: true } }, "first-task", modules)).toThrow("authorized");
    expect(() => selectPriorMemoryLanes(validSource, "unrelated", modules)).toThrow("related");
    expect(() => selectPriorMemoryLanes({ ...validSource, experiment: { ...validSource.experiment, runMode: "replay" } }, "first-task", modules)).toThrow("live");
    expect(() => selectPriorMemoryLanes({ ...validSource, memoryOps: [] }, "first-task", modules)).toThrow("no recorded");
    expect(() => selectPriorMemoryLanes(validSource, "first-task", { baseline: ["supermemory"], challenger: [] })).toThrow("prior baseline");
  });
});

describe("prior memory request boundary", () => {
  it("blocks publication, cold experiments and malformed read capabilities", async () => {
    const { validateLaunch } = await import("@/lib/security/launch-validation");
    const { createBaselineHarness } = await import("@/lib/modules/registry");
    vi.stubEnv("ANTHROPIC_API_KEY", "not-used");
    vi.stubEnv("DAYTONA_API_KEY", "not-used");
    const baseline = createBaselineHarness();
    const challenger = { ...baseline, enabledModules: ["supermemory"] };
    const memorySource = { experimentId: "validPrivateExperimentId123", readToken: "a".repeat(43) };
    const request = { taskSlug: "react-kanban-memory-followup", baseline, challenger,
      sandboxBackend: "daytona", memoryMode: "held_out", publishDemo: false, memorySource };
    expect(validateLaunch(request).memorySource).toEqual(memorySource);
    expect(() => validateLaunch({ ...request, publishDemo: true })).toThrow("private");
    expect(() => validateLaunch({ ...request, memoryMode: "cold" })).toThrow("warm/held-out");
    expect(() => validateLaunch({ ...request, taskSlug: "react-kanban-bugfix" })).toThrow("private");
    expect(() => validateLaunch({ ...request, memorySource: { ...memorySource, readToken: "not-authorized" } })).toThrow("Invalid private");
  });
});
