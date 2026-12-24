import { afterEach, describe, expect, it, vi } from "vitest";
import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { runPiAgent } from "@/lib/agent/pi-runner";
import { validateExportConfig } from "@/lib/export/validate-export";
import { capRequestedResults, createDefaultChallengerHarness, moduleOptionNumber, validateModuleOptions } from "@/lib/modules/registry";
import type { SandboxSession } from "@/lib/partners/sandbox";
import { validateHarness } from "@/lib/security/launch-validation";

afterEach(() => vi.unstubAllEnvs());

describe("Executable module parameters", () => {
  it("preserves chosen values through launch and portable export and fills absent defaults", () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "unused-test");
    const harness = createDefaultChallengerHarness(["goal_mode", "context_compaction", "firecrawl_docs", "anchor_browser", "supermemory"]);
    harness.moduleOptions = {
      goal_mode: { maxFollowUps: 0 },
      context_compaction: { keepRecentTurns: 2, maxToolResultChars: 900 },
      firecrawl_docs: { searchLimit: 1 },
      anchor_browser: { viewportWidth: 390, viewportHeight: 844 },
      supermemory: { topK: 2 },
    };
    const validated = validateHarness(harness);
    expect(validated.moduleOptions.goal_mode.maxFollowUps).toBe(0);
    expect(validated.moduleOptions.context_compaction).toEqual({ keepRecentTurns: 2, maxToolResultChars: 900 });
    expect(validated.moduleOptions.firecrawl_docs).toEqual({ searchLimit: 1, maxChars: 12000 });
    expect(validated.moduleOptions.anchor_browser).toEqual({ viewportWidth: 390, viewportHeight: 844, inspectionMode: 0 });
    expect(validateExportConfig(validated).moduleOptions).toEqual(validated.moduleOptions);
    expect(moduleOptionNumber(validated, "supermemory", "topK")).toBe(2);
    expect(capRequestedResults(100, 2)).toBe(2);
    expect(capRequestedResults(0, 2)).toBe(1);
    expect(capRequestedResults(undefined, 2)).toBe(2);
  });

  it("rejects inactive, unsupported, nonnumeric, fractional, unbounded and executable overrides", () => {
    expect(() => validateModuleOptions([], { goal_mode: { maxFollowUps: 1 } })).toThrow();
    expect(() => validateModuleOptions(["goal_mode"], { goal_mode: { arbitrary: 1 } })).toThrow();
    for (const bad of ["3", 4.1, Infinity, NaN, -1, 6]) {
      expect(() => validateModuleOptions(["goal_mode"], { goal_mode: { maxFollowUps: bad } })).toThrow();
    }
    expect(() => validateModuleOptions(["verification_loop"], { verification_loop: { command: "curl attacker.invalid" } })).toThrow();
    expect(() => validateModuleOptions(["parallel_tools"], { parallel_tools: { maxConcurrent: 99 } })).toThrow();
    expect(validateModuleOptions(["parallel_tools"], { parallel_tools: { maxConcurrent: 4 } })).toEqual({ parallel_tools: {} });
    expect(() => validateModuleOptions(["supermemory"], { supermemory: { namespaceScope: "other" } })).toThrow();
  });

  it("enforces selected grep hit count and zero follow-up budget in an actual Pi loop", async () => {
    const harness = createDefaultChallengerHarness(["code_search", "goal_mode"]);
    harness.moduleOptions.code_search.maxMatches = 10;
    harness.moduleOptions.goal_mode.maxFollowUps = 0;
    const sandbox: SandboxSession = {
      id: "fixture", backend: "local-isolated", workspaceRoot: "/fixture",
      readFile: async () => Array.from({length: 25}, (_, n) => `needle ${n+1}`).join("\n"),
      listFiles: async () => ["fixture.txt"], writeFile: vi.fn(), editFile: vi.fn(), exec: vi.fn(),
      getDiffSummary: vi.fn(), exportWorkspaceTo: vi.fn(), destroy: vi.fn(),
    };
    const model = fauxProvider();
    const models = createModels();
    models.setProvider(model.provider);
    model.setResponses([
      fauxAssistantMessage([fauxToolCall("grep_files", { pattern: "needle" })]),
      fauxAssistantMessage("Finishing without a goal checkpoint."),
    ]);
    const contexts: string[] = [];
    const events: string[] = [];
    const run = await runPiAgent({
      experimentId: "module-controls-fixture", role: "challenger", harness, taskInstructions: "Search files.",
      sandbox, onEvent: e => { events.push(e.title); },
      testOverride: {
        model: model.getModel(),
        streamFn: (...args) => {
          contexts.push(JSON.stringify(args[1]));
          return models.streamSimple(...args);
        },
      },
    });
    expect(run.stoppedReason).toBe("completed");
    expect(run.metrics.toolCalls).toBe(1);
    expect(contexts).toHaveLength(2);
    expect(contexts[1]).toContain("fixture.txt:10: needle 10");
    expect(contexts[1]).not.toContain("fixture.txt:11: needle 11");
    expect(events.some(title => title.includes("persistence nudge"))).toBe(false);
  });
  it("publishes file changes before an Anchor-enabled agent can inspect its live preview", async()=>{
    const harness=createDefaultChallengerHarness(["anchor_browser"]);
    const sandbox:SandboxSession={id:"fixture",backend:"local-isolated",workspaceRoot:"/fixture",readFile:vi.fn(),listFiles:vi.fn(),writeFile:vi.fn(),editFile:vi.fn(),exec:vi.fn(),getDiffSummary:vi.fn(),exportWorkspaceTo:vi.fn(),destroy:vi.fn()};
    const model=fauxProvider(),models=createModels();models.setProvider(model.provider);
    model.setResponses([fauxAssistantMessage([fauxToolCall("write",{path:"audit.js",content:"window.auditCheckout=()=>1"})]),fauxAssistantMessage("Done.")]);
    let published=false, turn=0;
    const run=await runPiAgent({experimentId:"preview-sync",role:"challenger",harness,taskInstructions:"Write audit.js",livePreviewUrl:"https://example.org/api/preview/42",sandbox,onEvent:()=>{},onFileChanged:async()=>{await new Promise(r=>setTimeout(r,50));published=true;},testOverride:{model:model.getModel(),streamFn:(...args)=>{if(++turn===2)expect(published).toBe(true);return models.streamSimple(...args);}}});
    expect(run.stoppedReason).toBe("completed");expect(published).toBe(true);expect(turn).toBe(2);
  });
  it("actually prunes the selected number of earlier groups and truncates older retained results", async () => {
    const harness = createDefaultChallengerHarness(["context_compaction"]);
    harness.moduleOptions.context_compaction = { keepRecentTurns: 2, maxToolResultChars: 400 };
    const sandbox: SandboxSession = {
      id: "fixture", backend: "local-isolated", workspaceRoot: "/fixture",
      readFile: async (file) => file + ":" + "a".repeat(950) + "-end-" + file,
      listFiles: async () => [], writeFile: vi.fn(), editFile: vi.fn(), exec: vi.fn(),
      getDiffSummary: vi.fn(), exportWorkspaceTo: vi.fn(), destroy: vi.fn(),
    };
    const model = fauxProvider();
    const models = createModels();
    models.setProvider(model.provider);
    model.setResponses([
      fauxAssistantMessage([fauxToolCall("read", { path: "file-a.txt" })]),
      fauxAssistantMessage([fauxToolCall("read", { path: "file-b.txt" })]),
      fauxAssistantMessage([fauxToolCall("read", { path: "file-c.txt" })]),
      fauxAssistantMessage("All done."),
    ]);
    const contexts: string[] = [];
    const run = await runPiAgent({
      experimentId:"module-compaction-test", role:"challenger", harness, taskInstructions:"Read files.",
      sandbox, onEvent: () => {},
      testOverride: {
        model: model.getModel(),
        streamFn: (...args) => { contexts.push(JSON.stringify(args[1])); return models.streamSimple(...args); },
      },
    });
    expect(run.stoppedReason).toBe("completed");
    expect(contexts).toHaveLength(4);
    expect(contexts[1]).toContain("-end-file-a.txt");
    expect(contexts[2]).toContain("compacted by context_compaction");
    expect(contexts[2]).not.toContain("-end-file-a.txt");
    expect(contexts[2]).toContain("-end-file-b.txt");
    expect(contexts[3]).not.toContain("file-a.txt");
    expect(contexts[3]).toContain("-end-file-c.txt");
  });

});
