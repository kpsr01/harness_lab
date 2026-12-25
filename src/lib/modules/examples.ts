import { createBaselineHarness, MODULE_REGISTRY } from "./registry";
import type { HarnessConfig, MemoryMode, ModuleId, PartnerId } from "@/lib/types/harness";

/** The three recorded tests on the home page. Each changes exactly one tool. */
export const EXAMPLES = [
  {
    id: "docs", partner: "firecrawl", module: "firecrawl_docs", task: "firecrawl-buildbreak-spec", memoryMode: "cold",
    record: "j572m50jf4c7hh4x5b577h7rfs8mqnk5",
    repeats: ["j574n0bwrq39w5a7y00g7zm4nx8mpv2m", "j575af8rb9cd6ks044vjp6w7058mpfxa"], answer: "b",
    note: "The plain agent’s machine couldn’t open the website, so it had no way to look up the rules. Three runs gave the same scores.",
  },
  {
    id: "browser", partner: "anchorbrowser", module: "anchor_browser", task: "checkout-release-audit", memoryMode: "cold",
    record: "j576q1v0k84ycmf0c2y7g6309d8mqqgx", repeats: [], answer: "same",
    note: "One run of each agent. The checkout is a simulation.",
  },
  {
    id: "memory", partner: "supermemory", module: "supermemory", task: "react-kanban-memory-followup", memoryMode: "warm",
    record: "j57dwrwbsy7vaw17p4sct0hbn18mpxnk", repeats: [], answer: "b",
    note: "One run of each agent. We filled the memory with three sample team notes.",
  },
] as const satisfies readonly {
  id: string; partner: PartnerId; module: ModuleId; task: string; memoryMode: MemoryMode; record: string; repeats: readonly string[]; answer: "a" | "b" | "same"; note: string;
}[];
/** What a reader should know before trusting a recorded run, if it is one of the examples. */
export const recordNote = (id: string) => EXAMPLES.find(({ record, repeats }) => [record, ...repeats].some(item => item === id))?.note;
export type Example = typeof EXAMPLES[number];
export type ExampleId = Example["id"];

export const TEST_MODEL = { provider: "anthropic", modelId: "claude-haiku-5-5", temperature: 0, maxTokens: 4096, thinkingLevel: "off" } as const;
export const TEST_BUDGETS = { maxTurns: 16, maxToolCalls: 36, timeoutMs: 120_000, maxCostUsd: 0.10 } as const;

/** Two identical harnesses, except for the tools each one is given. */
export function createPair(tools: ModuleId[], options: HarnessConfig["moduleOptions"] = {}): { baseline: HarnessConfig; challenger: HarnessConfig } {
  const base = createBaselineHarness();
  const make = (name: string, slug: string, modules: ModuleId[]): HarnessConfig => ({
    ...base, name, slug, enabledModules: modules, model: { ...TEST_MODEL }, budgets: { ...TEST_BUDGETS },
    toolExecutionMode: modules.includes("parallel_tools") ? "parallel" : "sequential",
    moduleOptions: Object.fromEntries(modules.map(id => [id, { ...MODULE_REGISTRY[id].defaultOptions, ...options[id] }])),
  });
  return { baseline: make("Agent A", "agent-a", []), challenger: make("Agent B", "agent-b", tools) };
}

export function createExample(id: ExampleId) {
  const example = EXAMPLES.find(item => item.id === id);
  if (!example) throw new Error("Unknown example");
  return {
    task: example.task, memoryMode: example.memoryMode,
    ...createPair([example.module], id === "browser" ? { anchor_browser: { inspectionMode: 1, viewportWidth: 360, viewportHeight: 844 } } : {}),
  };
}
