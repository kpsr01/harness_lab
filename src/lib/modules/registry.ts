import type {
  ConfigDiffItem,
  HarnessConfig,
  ModelProvider,
  ModuleDefinition,
  ModuleId,
} from "@/lib/types/harness";

export const BASELINE_SYSTEM_PROMPT = `You are a focused software engineer working inside an isolated coding sandbox.
Use the provided tools (read, write, edit, bash) to inspect the repository, fix or implement the requested changes, and verify your work before finishing.
Keep changes minimal, clean, and well-tested.`;

/** Latest 3 models per provider verified against @earendil-works/pi-ai (Dec 2026). */
export const PROVIDER_MODELS: Record<
  ModelProvider,
  Array<{ id: string; label: string; note: string; tier: string }>
> = {
  anthropic: [
    {
      id: "claude-sonnet-5-6",
      label: "Claude Sonnet 5.6",
      note: "Fast agentic coding workhorse ($2 / $10)",
      tier: "Balanced",
    },
    {
      id: "claude-opus-5-6",
      label: "Claude Opus 5.6",
      note: "Flagship deep coding & reasoning ($4 / $20)",
      tier: "Flagship",
    },
    {
      id: "claude-haiku-5-5",
      label: "Claude Haiku 5.5",
      note: "Ultra-fast low-cost baseline ($0.10 / $0.50)",
      tier: "Fast",
    },
  ],
  openai: [
    {
      id: "gpt-6.3-astra",
      label: "GPT-6.3 Astra",
      note: "Frontier reasoning & complex coding ($8 / $40)",
      tier: "Flagship",
    },
    {
      id: "gpt-6.2-sol",
      label: "GPT-6.2 Sol",
      note: "Everyday balanced coding model ($2 / $10)",
      tier: "Balanced",
    },
    {
      id: "gpt-6.1-terra",
      label: "GPT-6.1 Terra",
      note: "High-speed cost-efficient tier ($1 / $5)",
      tier: "Fast",
    },
  ],
  google: [
    {
      id: "gemini-helium",
      label: "Gemini Helium",
      note: "Latest flagship reasoning & coding ($1.50 / $7.50)",
      tier: "Flagship",
    },
    {
      id: "gemini-4-neon",
      label: "Gemini 4 Neon",
      note: "High-capability Gemini 4 tier ($3 / $15)",
      tier: "Pro",
    },
    {
      id: "gemini-3.8-flash",
      label: "Gemini 3.8 Flash",
      note: "Long-horizon agentic coding workhorse ($1.50 / $7.50)",
      tier: "Fast",
    },
  ],
  "openai-compatible": [
    {
      id: "custom-model",
      label: "Custom Endpoint",
      note: "OpenAI-compatible server",
      tier: "Custom",
    },
  ],
};

export const MODULE_REGISTRY: Record<ModuleId, ModuleDefinition> = {
  plan_mode: {
    id: "plan_mode",
    name: "Plan Mode",
    shortLabel: "Plan Mode",
    category: "planning",
    description:
      "Enforces a plan-first gate via Pi beforeToolCall: blocks file edits until the agent records its root-cause diagnosis and step-by-step plan.",
    effectSummary: "Blocks edits until `plan` is recorded",
    envVarsRequired: [],
    defaultOptions: { enforcePlanBeforeEdit: true },
  },
  goal_mode: {
    id: "goal_mode",
    name: "/goal Mode",
    shortLabel: "/goal Mode",
    category: "execution",
    description:
      "Autonomous persistence loop: adds `goal_checkpoint` and uses Pi follow-up turns so the agent keeps auditing edge cases until every requirement is verified.",
    effectSummary: "Auto-continues until `goal_checkpoint` verified",
    envVarsRequired: [],
    defaultOptions: { maxFollowUps: 2 },
  },
  parallel_tools: {
    id: "parallel_tools",
    name: "Parallel Tool Execution",
    shortLabel: "Parallel Tools",
    category: "execution",
    description:
      "Switches Pi core from sequential tool execution to concurrent batching for independent reads, searches, and inspections.",
    effectSummary: "Agent toolExecution: 'parallel'",
    envVarsRequired: [],
    defaultOptions: { maxConcurrent: 4 },
    changesExecutionMode: "parallel",
  },
  code_search: {
    id: "code_search",
    name: "Code Search (Grep & Find)",
    shortLabel: "Code Search",
    category: "coding",
    description:
      "Adds fast structured `grep_files` and `find_files` tools so the agent locates symbols and files cleanly without brittle shell commands.",
    effectSummary: "Adds `grep_files` & `find_files` tools",
    envVarsRequired: [],
    defaultOptions: { maxMatches: 60 },
  },
  multi_edit: {
    id: "multi_edit",
    name: "Atomic Multi-Edit",
    shortLabel: "Multi-Edit",
    category: "coding",
    description:
      "Adds `batch_edit` to apply multiple surgical replacements atomically in one turn with pre-validation (all-or-nothing).",
    effectSummary: "Adds atomic `batch_edit` tool",
    envVarsRequired: [],
    defaultOptions: { atomic: true },
  },
  diff_inspector: {
    id: "diff_inspector",
    name: "Diff Self-Review",
    shortLabel: "Diff Review",
    category: "verification",
    description:
      "Adds `inspect_diff` so the agent reviews its full workspace diff before finishing to catch unintended edits or missed requirements.",
    effectSummary: "Adds `inspect_diff` workspace review tool",
    envVarsRequired: [],
    defaultOptions: { includeSummary: true },
  },
  read_before_edit: {
    id: "read_before_edit",
    name: "Read-Before-Edit Guard",
    shortLabel: "Read Guard",
    category: "verification",
    description:
      "Pi beforeToolCall safety hook requiring the agent to `read` a file before calling `edit`, preventing blind patch errors.",
    effectSummary: "Blocks `edit` on unread files",
    envVarsRequired: [],
    defaultOptions: { strict: true },
  },
  verification_loop: {
    id: "verification_loop",
    name: "Self-Verification Loop",
    shortLabel: "Verify Loop",
    category: "verification",
    description:
      "Adds `verify_workspace` tool for structured post-edit test runs and explicit exit-code reporting.",
    effectSummary: "Adds `verify_workspace` test runner",
    envVarsRequired: [],
    defaultOptions: { command: "npm test" },
  },
  context_compaction: {
    id: "context_compaction",
    name: "Context Compaction",
    shortLabel: "Compaction",
    category: "execution",
    description:
      "Turn-atomic Pi transformContext middleware that prunes verbose older tool outputs while preserving tool_use/tool_result pairing.",
    effectSummary: "Turn-safe context pruning middleware",
    envVarsRequired: [],
    defaultOptions: { keepRecentTurns: 6, maxToolResultChars: 3200 },
  },
  anchor_browser: {
    id: "anchor_browser",
    name: "Anchor Browser Inspector",
    shortLabel: "Anchor Browser",
    category: "browser",
    partnerId: "anchorbrowser",
    description:
      "Adds `browser_inspect` powered by Anchor Browser to open the run's live preview URL in real headless Chromium and inspect computed CSS, DOM, and interactions.",
    effectSummary: "Live headless Chromium DOM & CSS inspection",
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
      "Adds `docs_fetch` and `docs_search` via Firecrawl to scrape JS-rendered external specs and API docs into clean Markdown.",
    effectSummary: "Scrapes live external docs via Firecrawl",
    envVarsRequired: ["FIRECRAWL_API_KEY"],
    defaultOptions: { maxChars: 12000 },
  },
  supermemory: {
    id: "supermemory",
    name: "Supermemory Project Memory",
    shortLabel: "Supermemory",
    category: "memory",
    partnerId: "supermemory",
    description:
      "Adds namespace-isolated persistent project memory (`memory_search`, `memory_save`) via Supermemory to recall cross-session architecture conventions.",
    effectSummary: "Isolated cross-task memory via Supermemory",
    envVarsRequired: ["SUPERMEMORY_API_KEY"],
    defaultOptions: { namespaceScope: "experiment", topK: 5 },
  },
};

export const MODULE_LIST: ModuleDefinition[] = Object.values(MODULE_REGISTRY);

export function createBaselineHarness(): HarnessConfig {
  return {
    name: "Harness 1 (Baseline)",
    slug: "harness-1-baseline",
    version: 1,
    description:
      "Minimal Pi core agent: 1 model, fixed short system prompt, 4 core tools (read, write, edit, bash), sequential execution.",
    systemPrompt: BASELINE_SYSTEM_PROMPT,
    model: {
      provider: "anthropic",
      modelId: "claude-sonnet-5-6",
      temperature: 0,
      maxTokens: 4096,
      thinkingLevel: "off",
    },
    toolExecutionMode: "sequential",
    enabledModules: [],
    moduleOptions: {},
    budgets: {
      maxTurns: 16,
      maxToolCalls: 36,
      timeoutMs: 180_000,
      maxCostUsd: 1.5,
    },
  };
}

export function createDefaultChallengerHarness(
  modules: ModuleId[] = ["verification_loop"],
): HarnessConfig {
  const base = createBaselineHarness();
  return {
    ...base,
    name: "Harness 2 (Challenger)",
    slug: "harness-2-challenger",
    version: 1,
    parentSlug: base.slug,
    description:
      "Forked from Baseline with controlled harness and partner modules enabled.",
    toolExecutionMode: base.toolExecutionMode,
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

  for (const [field, b, c] of [
    ["Temperature", baseline.model.temperature, challenger.model.temperature],
    ["Token Limit", baseline.model.maxTokens, challenger.model.maxTokens],
    ["Model Endpoint", baseline.model.baseUrl ?? "(provider default)", challenger.model.baseUrl ?? "(provider default)"],
  ] as const) {
    if (b !== c) diffs.push({
      field, category: "model",
      baselineValue: field === "Model Endpoint" ? "configured endpoint" : String(b),
      challengerValue: field === "Model Endpoint" ? "different endpoint" : String(c),
    });
  }

  const baseThink = baseline.model.thinkingLevel ?? "off";
  const chalThink = challenger.model.thinkingLevel ?? "off";
  if (baseThink !== chalThink) {
    diffs.push({
      field: "Reasoning",
      category: "model",
      baselineValue: baseThink,
      challengerValue: chalThink,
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

  const baseExecution = baseline.enabledModules.includes("parallel_tools") ? "parallel" : baseline.toolExecutionMode;
  const chalExecution = challenger.enabledModules.includes("parallel_tools") ? "parallel" : challenger.toolExecutionMode;
  const parallelToggleChanged = baseline.enabledModules.includes("parallel_tools") !== challenger.enabledModules.includes("parallel_tools");
  if (baseExecution !== chalExecution && !parallelToggleChanged) {
    diffs.push({
      field: "Tool Execution",
      category: "execution",
      baselineValue: baseExecution,
      challengerValue: chalExecution,
    });
  }

  const baseSet = new Set(baseline.enabledModules);
  const chalSet = new Set(challenger.enabledModules);

  for (const mod of MODULE_LIST) {
    const inBase = baseSet.has(mod.id);
    const inChal = chalSet.has(mod.id);
    if (inBase !== inChal) {
      diffs.push({
        field: mod.shortLabel,
        category: "module",
        baselineValue: inBase ? "on" : "off",
        challengerValue: inChal ? "on" : "off",
      });
    } else if (inBase && inChal) {
      const normalize = (options: Record<string, string | number | boolean>) =>
        JSON.stringify(Object.fromEntries(Object.entries(options).sort(([a], [b]) => a.localeCompare(b))));
      const baseOptions = normalize({ ...mod.defaultOptions, ...baseline.moduleOptions[mod.id] });
      const chalOptions = normalize({ ...mod.defaultOptions, ...challenger.moduleOptions[mod.id] });
      if (baseOptions !== chalOptions) {
        diffs.push({
          field: `${mod.shortLabel} Options`, category: "module",
          baselineValue: baseOptions, challengerValue: chalOptions,
        });
      }
    }
  }

  if (
    baseline.budgets.maxTurns !== challenger.budgets.maxTurns ||
    baseline.budgets.maxToolCalls !== challenger.budgets.maxToolCalls ||
    baseline.budgets.timeoutMs !== challenger.budgets.timeoutMs ||
    baseline.budgets.maxCostUsd !== challenger.budgets.maxCostUsd
  ) {
    diffs.push({
      field: "Budgets",
      category: "budget",
      baselineValue: `${baseline.budgets.maxTurns}t / ${baseline.budgets.maxToolCalls}c / ${Math.round(baseline.budgets.timeoutMs / 1000)}s / $${baseline.budgets.maxCostUsd}`,
      challengerValue: `${challenger.budgets.maxTurns}t / ${challenger.budgets.maxToolCalls}c / ${Math.round(challenger.budgets.timeoutMs / 1000)}s / $${challenger.budgets.maxCostUsd}`,
    });
  }

  return diffs;
}
