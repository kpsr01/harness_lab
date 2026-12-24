import type { CustomTaskInput, HarnessConfig, MemoryMode, SandboxBackend } from "@/lib/types/harness";
import { MODULE_REGISTRY, PROVIDER_MODELS } from "@/lib/modules/registry";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import { allowLocalBackend } from "./operator-session";
import { type ProviderKeys, requestKeyForProvider, validateProviderKeys } from "./provider-keys";

type PlainObject = Record<string, unknown>;

function object(value: unknown, label: string): PlainObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  return value as PlainObject;
}

function string(value: unknown, label: string, maximum: number, optional = false): string | undefined {
  if (value === undefined && optional) return undefined;
  if (typeof value !== "string" || value.length > maximum || (!optional && !value.trim())) {
    throw new Error(`${label} must be a non-empty string of at most ${maximum} characters.`);
  }
  return value;
}

function numeric(value: unknown, label: string, min: number, max: number, integer = true): number {
  if (typeof value !== "number" || !Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function oneOf<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  if (typeof value !== "string" || !choices.includes(value as T)) throw new Error(`Unsupported ${label}.`);
  return value as T;
}

export const PUBLIC_RUN_LIMITS = {
  turns: 40,
  toolCalls: 80,
  timeoutMs: 180_000,
  costUsd: 1.5,
  maxTokens: 8192,
} as const;

export function validateHarness(input: unknown, providerKeys?: ProviderKeys): HarnessConfig {
  const raw = object(input, "harness");
  const model = object(raw.model, "model");
  const budgets = object(raw.budgets, "budgets");
  const provider = oneOf(model.provider, ["anthropic", "openai", "google"] as const, "model provider");
  const modelId = oneOf(model.modelId, PROVIDER_MODELS[provider].map((m) => m.id), "model ID");
  const providerReady = provider === "google"
    ? (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY)
    : process.env[provider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY"];
  if (!requestKeyForProvider(providerKeys, provider) && !providerReady?.trim()) throw new Error("Selected model provider is not configured. Add an API key or select a configured provider.");
  if (model.baseUrl !== undefined) throw new Error("Custom model provider URLs are not accepted.");
  if (!Array.isArray(raw.enabledModules) || raw.enabledModules.length > Object.keys(MODULE_REGISTRY).length) throw new Error("Invalid module list.");
  const moduleIds = Object.keys(MODULE_REGISTRY) as HarnessConfig["enabledModules"];
  const enabledModules = Array.from(new Set(raw.enabledModules.map((m) => oneOf(m, moduleIds, "module ID"))));
  // The runtime currently uses fixed module policies. Restrict persisted values
  // to the registry's defaults instead of accepting arbitrary executable strings.
  const moduleOptions: HarnessConfig["moduleOptions"] = {};
  for (const id of enabledModules) moduleOptions[id] = { ...MODULE_REGISTRY[id].defaultOptions };
  const slug = string(raw.slug, "harness slug", 80)!;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) throw new Error("Harness slug contains unsupported characters.");
  return {
    name: string(raw.name, "harness name", 120)!,
    slug,
    version: numeric(raw.version, "harness version", 1, 1_000_000),
    description: string(raw.description, "description", 1000, true) ?? "",
    systemPrompt: string(raw.systemPrompt, "system prompt", 12_000)!,
    model: {
      provider, modelId,
      temperature: numeric(model.temperature, "temperature", 0, 2, false),
      maxTokens: numeric(model.maxTokens, "max output tokens", 256, PUBLIC_RUN_LIMITS.maxTokens),
      thinkingLevel: model.thinkingLevel === undefined ? undefined : oneOf(model.thinkingLevel, ["off", "minimal", "low", "medium", "high"] as const, "thinking level"),
    },
    toolExecutionMode: oneOf(raw.toolExecutionMode, ["sequential", "parallel"], "tool execution mode"),
    enabledModules,
    moduleOptions,
    budgets: {
      maxTurns: numeric(budgets.maxTurns, "turn budget", 1, PUBLIC_RUN_LIMITS.turns),
      maxToolCalls: numeric(budgets.maxToolCalls, "tool budget", 1, PUBLIC_RUN_LIMITS.toolCalls),
      timeoutMs: numeric(budgets.timeoutMs, "time budget", 5_000, PUBLIC_RUN_LIMITS.timeoutMs),
      maxCostUsd: numeric(budgets.maxCostUsd, "model cost cap", 0.01, PUBLIC_RUN_LIMITS.costUsd, false),
    },
  };
}

export function validateCustomTask(input: unknown): CustomTaskInput {
  const raw = object(input, "custom task");
  const starterFileName = string(raw.starterFileName, "starter filename", 300, true);
  if (starterFileName && (!/^[\w.-]+(?:\/[\w.-]+)*$/.test(starterFileName) || starterFileName.split("/").some((part) => part === "." || part === ".." || part.startsWith(".harness")))) {
    throw new Error("Starter filename must be a safe workspace-relative path.");
  }
  let githubRepo: CustomTaskInput["githubRepo"];
  if (raw.githubRepo !== undefined) {
    const repo = object(raw.githubRepo, "pinned GitHub repository");
    const repository = string(repo.repository, "GitHub repository", 220)!;
    const commitSha = string(repo.commitSha, "Git commit SHA", 40)!;
    if (!/^[a-f0-9]{40}$/i.test(commitSha)) throw new Error("Use the full pinned commit SHA.");
    githubRepo = { repository, commitSha };
  }
  return {
    title: string(raw.title, "custom task title", 180)!,
    instructions: string(raw.instructions, "custom task instructions", 12_000)!,
    starterFileName,
    starterFileContent: string(raw.starterFileContent, "starter file", 100_000, true),
    verifyCommand: string(raw.verifyCommand, "verification command", 1000, true),
    githubRepo,
  };
}

export function validateLaunch(input: unknown): {
  title?: string;
  taskSlug: string;
  customTask?: CustomTaskInput;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  publishDemo: boolean;
  providerKeys?: ProviderKeys;
  memorySource?: { experimentId: string; readToken: string };
} {
  const raw = object(input, "launch request");
  if (raw.mode !== undefined && raw.mode !== "live") throw new Error("Only live experiments can be launched here.");
  const taskSlug = string(raw.taskSlug, "task slug", 180)!;
  if (taskSlug !== "custom" && !getTaskBySlug(taskSlug)) throw new Error("Unknown challenge.");
  const sandboxBackend = oneOf(raw.sandboxBackend ?? "daytona", ["daytona", "instabox", "local-isolated"], "sandbox backend");
  if (sandboxBackend === "local-isolated" && !allowLocalBackend()) throw new Error("Local shell execution is disabled. Select an isolated remote sandbox.");
  if (sandboxBackend === "daytona" && !process.env.DAYTONA_API_KEY?.trim()) throw new Error("Daytona is not configured.");
  if (sandboxBackend === "instabox" && !process.env.INSTABOX_API_KEY?.trim()) throw new Error("Instabox is not configured.");
  const customTask = taskSlug === "custom" ? validateCustomTask(raw.customTask) : undefined;
  if (customTask?.githubRepo && sandboxBackend === "local-isolated") throw new Error("Imported code requires a remote sandbox.");
  if (customTask && raw.publishDemo === true) throw new Error("Custom tasks cannot be published.");
  const providerKeys = validateProviderKeys(raw.providerKeys);
  if (Object.values(providerKeys).some(Boolean) && sandboxBackend === "local-isolated") throw new Error("Personal API keys require remote isolated sandboxes.");
  const baseline = validateHarness(raw.baseline, providerKeys);
  const challenger = validateHarness(raw.challenger, providerKeys);
  const publicInputs = JSON.stringify({ title: raw.title, taskSlug, customTask, baseline, challenger });
  if (Object.values(providerKeys).some(key => key && publicInputs.includes(key))) throw new Error("Keep API keys in the dedicated credential fields, not task or harness text.");
  // Only ship selected providers to the worker; discard any unused entry.
  for (const key of ["openai", "google"] as const) {
    if (baseline.model.provider !== key && challenger.model.provider !== key) delete providerKeys[key];
  }
  const memoryMode = oneOf(raw.memoryMode ?? "cold", ["cold", "warm", "held_out"] as const, "memory mode");
  let memorySource: { experimentId: string; readToken: string } | undefined;
  if (raw.memorySource !== undefined) {
    if (memoryMode === "cold" || !getTaskBySlug(taskSlug)?.memoryFollowUpOf ||
        raw.publishDemo === true ||
        ![baseline, challenger].some((harness) => harness.enabledModules.includes("supermemory"))) {
      throw new Error("Prior-run memory requires a private warm/held-out benchmark with memory enabled.");
    }
    const source = object(raw.memorySource, "memory source");
    const experimentId = string(source.experimentId, "prior experiment ID", 80)!;
    const readToken = string(source.readToken, "prior experiment capability", 80)!;
    if (!/^[a-zA-Z0-9_-]{16,80}$/.test(experimentId) || !/^[a-zA-Z0-9_-]{43}$/.test(readToken)) {
      throw new Error("Invalid private prior-run memory reference.");
    }
    memorySource = { experimentId, readToken };
  }
  const taskTimeCap = taskSlug === "react-kanban-bugfix" ? 120_000 : PUBLIC_RUN_LIMITS.timeoutMs;
  baseline.budgets.timeoutMs = Math.min(baseline.budgets.timeoutMs, taskTimeCap);
  challenger.budgets.timeoutMs = Math.min(challenger.budgets.timeoutMs, taskTimeCap);
  return {
    title: string(raw.title, "experiment title", 180, true),
    taskSlug,
    customTask,
    baseline,
    challenger,
    sandboxBackend,
    memoryMode,
    publishDemo: raw.publishDemo === true,
    providerKeys,
    memorySource,
  };
}
