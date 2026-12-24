import type {
  ConfigDiffItem,
  HarnessConfig,
  ModuleDefinition,
  ModuleId,
} from "@/lib/types/harness";

export const BASELINE_SYSTEM_PROMPT = `You are a focused software engineer working inside an isolated coding sandbox.
Use the provided tools (read, write, edit, bash) to inspect the repository, fix or implement the requested changes, and verify your work before finishing.
Keep changes minimal, clean, and well-tested.`;

export const MODULE_REGISTRY: Record<ModuleId, ModuleDefinition> = {
  parallel_tools: {
    id: "parallel_tools",
    name: "Parallel Tool Execution",
    shortLabel: "Parallel Tools",
    category: "execution",
    description:
      "Switches Pi core from sequential tool calls to concurrent tool batching for independent reads and inspections.",
    effectSummary: "Enables Agent toolExecution: 'parallel'",
    envVarsRequired: [],
    defaultOptions: { maxConcurrent: 4 },
    changesExecutionMode: "parallel",
  },
  context_compaction: {
    id: "context_compaction",
    name: "Context Compaction Middleware",
    shortLabel: "Compaction",
    category: "execution",
    description:
      "Applies Pi transformContext middleware to prune bulky tool outputs and summarize older turns before context bloat.",
    effectSummary: "Prunes verbose tool outputs beyond 12 messages",
    envVarsRequired: [],
    defaultOptions: { maxMessagesBeforeCompact: 12, maxToolResultChars: 3200 },
  },
  planning_scratchpad: {
    id: "planning_scratchpad",
    name: "Structured Planning Scratchpad",
    shortLabel: "Plan Tool",
    category: "execution",
    description:
      "Adds a lightweight `plan` tool and system guidance so the agent tracks hypotheses, files to edit, and verification steps.",
    effectSummary: "Adds `plan` state tool to Pi agent",
    envVarsRequired: [],
    defaultOptions: { enforcePlanBeforeEdit: false },
  },
  verification_loop: {
    id: "verification_loop",
    name: "Automated Self-Verification Hook",
    shortLabel: "Verify Loop",
    category: "verification",
    description:
      "Adds a `verify_workspace` tool and afterToolCall hook that tracks test execution after file edits.",
    effectSummary: "Tracks post-edit test verification runs",
    envVarsRequired: [],
    defaultOptions: { command: "npm test" },
  },
  supermemory: {
    id: "supermemory",
    name: "Supermemory Project Memory",
    shortLabel: "Supermemory",
    category: "memory",
    partnerId: "supermemory",
    description:
      "Adds namespace-isolated persistent project memory (`memory_search`, `memory_save`) backed by Supermemory.",
    effectSummary: "Isolated cross-task memory via Supermemory SDK",
    envVarsRequired: ["SUPERMEMORY_API_KEY"],
    defaultOptions: { namespaceScope: "experiment", topK: 5 },
  },
  anchor_browser: {
    id: "anchor_browser",
    name: "Anchor Browser Inspector",
    shortLabel: "Anchor Browser",
    category: "browser",
    partnerId: "anchorbrowser",
    description:
      "Adds `browser_inspect` tool powered by Anchor Browser to inspect live DOM state, console errors, and layout metrics.",
    effectSummary: "Remote browser DOM & console inspection",
    envVarsRequired: ["ANCHORBROWSER_API_KEY"],
    defaultOptions: { viewportWidth: 1280, viewportHeight: 800 },
  },
  firecrawl_docs: {
    id: "firecrawl_docs",
    name: "Firecrawl Docs Retrieval",
    shortLabel: "Firecrawl Docs",
    category: "docs",
    partnerId: "firecrawl",
    description:
      "Adds `docs_fetch` and `docs_search` tools backed by Firecrawl to fetch clean Markdown from external documentation.",
    effectSummary: "Live external docs scraping via Firecrawl",
    envVarsRequired: ["FIRECRAWL_API_KEY"],
    defaultOptions: { maxChars: 8000 },
  },
  composio_github: {
    id: "composio_github",
    name: "Composio Read-Only GitHub Context",
    shortLabel: "Composio GitHub",
    category: "context",
    partnerId: "composio",
    description:
      "Adds `github_context` tool via Composio for authorized, read-only repository metadata and issue lookups.",
    effectSummary: "Read-only GitHub issue & repo context",
    envVarsRequired: ["COMPOSIO_API_KEY"],
    defaultOptions: { readOnly: true },
  },
  revyl_visual_verify: {
    id: "revyl_visual_verify",
    name: "Revyl Visual Verification",
    shortLabel: "Revyl Verify",
    category: "verification",
    partnerId: "revyl",
    description:
      "Adds visual regression assertion checks using the checked-in `verify.config.ts` specification and Revyl adapter.",
    effectSummary: "Visual assertion gate via Revyl config",
    envVarsRequired: ["REVYL_API_KEY"],
    defaultOptions: { failOnLayoutShift: true },
  },
};

export const MODULE_LIST: ModuleDefinition[] = Object.values(MODULE_REGISTRY);

export function createBaselineHarness(): HarnessConfig {
  return {
    name: "Pi Minimal Baseline",
    slug: "pi-minimal-baseline",
    version: 1,
    description:
      "Minimal Pi core agent: 1 model, fixed short system prompt, 4 core tools (read, write, edit, bash), sequential execution, no extra middleware.",
    systemPrompt: BASELINE_SYSTEM_PROMPT,
    model: {
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
      temperature: 0,
      maxTokens: 4096,
    },
    toolExecutionMode: "sequential",
    enabledModules: [],
    moduleOptions: {},
    budgets: {
      maxTurns: 18,
      maxToolCalls: 40,
      timeoutMs: 180_000,
      maxCostUsd: 1.5,
    },
  };
}

export function createDefaultChallengerHarness(
  modules: ModuleId[] = ["parallel_tools", "planning_scratchpad", "verification_loop"],
): HarnessConfig {
  const base = createBaselineHarness();
  const hasParallel = modules.includes("parallel_tools");
  return {
    ...base,
    name: "Challenger v1",
    slug: "challenger-v1",
    version: 1,
    parentSlug: base.slug,
    description:
      "Forked from Pi Minimal Baseline with controlled harness modules enabled.",
    toolExecutionMode: hasParallel ? "parallel" : "sequential",
    enabledModules: [...modules],
    moduleOptions: Object.fromEntries(
      modules.map((id) => [id, { ...MODULE_REGISTRY[id].defaultOptions }]),
    ),
  };
}

export function computeHarnessDiff(
  baseline: HarnessConfig,
  challenger: HarnessConfig,
): ConfigDiffItem[] {
  const diffs: ConfigDiffItem[] = [];

  if (
    baseline.model.provider !== challenger.model.provider ||
    baseline.model.modelId !== challenger.model.modelId
  ) {
    diffs.push({
      field: "Model",
      category: "model",
      baselineValue: `${baseline.model.provider}/${baseline.model.modelId}`,
      challengerValue: `${challenger.model.provider}/${challenger.model.modelId}`,
    });
  }

  if (baseline.model.temperature !== challenger.model.temperature) {
    diffs.push({
      field: "Temperature",
      category: "model",
      baselineValue: String(baseline.model.temperature),
      challengerValue: String(challenger.model.temperature),
    });
  }

  if (baseline.systemPrompt.trim() !== challenger.systemPrompt.trim()) {
    diffs.push({
      field: "System Prompt",
      category: "prompt",
      baselineValue: `${baseline.systemPrompt.length} chars`,
      challengerValue: `${challenger.systemPrompt.length} chars (modified)`,
    });
  }

  if (baseline.toolExecutionMode !== challenger.toolExecutionMode) {
    diffs.push({
      field: "Tool Execution",
      category: "execution",
      baselineValue: baseline.toolExecutionMode,
      challengerValue: challenger.toolExecutionMode,
    });
  }

  const baseSet = new Set(baseline.enabledModules);
  const chalSet = new Set(challenger.enabledModules);

  for (const mod of MODULE_LIST) {
    const inBase = baseSet.has(mod.id);
    const inChal = chalSet.has(mod.id);
    if (inBase !== inChal) {
      diffs.push({
        field: mod.name,
        category: "module",
        baselineValue: inBase ? "enabled" : "off",
        challengerValue: inChal ? "enabled" : "off",
      });
    }
  }

  if (
    baseline.budgets.maxTurns !== challenger.budgets.maxTurns ||
    baseline.budgets.maxToolCalls !== challenger.budgets.maxToolCalls ||
    baseline.budgets.timeoutMs !== challenger.budgets.timeoutMs
  ) {
    diffs.push({
      field: "Budgets",
      category: "budget",
      baselineValue: `${baseline.budgets.maxTurns} turns / ${baseline.budgets.maxToolCalls} tools / ${Math.round(baseline.budgets.timeoutMs / 1000)}s`,
      challengerValue: `${challenger.budgets.maxTurns} turns / ${challenger.budgets.maxToolCalls} tools / ${Math.round(challenger.budgets.timeoutMs / 1000)}s`,
    });
  }

  return diffs;
}
