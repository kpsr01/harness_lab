import { MODULE_REGISTRY } from "@/lib/modules/registry";
import type { HarnessConfig, ModuleId } from "@/lib/types/harness";

function object(input: unknown, label: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(`Invalid ${label}.`);
  return input as Record<string, unknown>;
}

function safeString(value: unknown, label: string, max: number, allowEmpty = false): string {
  if (typeof value !== "string" || value.length > max || (!allowEmpty && !value.trim())) {
    throw new Error(`Invalid ${label}.`);
  }
  if (/\[REDACTED(?: URL)?\]/i.test(value)) {
    throw new Error("This public configuration was redacted; an exact export is unavailable.");
  }
  // Refuse credential-bearing exports rather than silently changing a saved
  // configuration or echoing a suspected secret in the error.
  const looksSecret = /(?:sk-[\w-]{12,}|gh[pousr]_[\w-]{12,}|github_pat_[\w-]{12,}|ibk_[\w-]{12,}|AIza[\w-]{20,}|eyJ[\w-]+\.[\w-]+\.[\w-]+|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[\w.-]{10,}|(?:api[_-]?key|password|secret|token)\s*[:=]\s*["']?[\w.-]{12,})/i.test(value);
  const matchesConfiguredSecret = Object.entries(process.env).some(([key, secret]) =>
    /(?:KEY|SECRET|TOKEN|PASSWORD|DSN)/i.test(key) && secret && secret.length >= 8 && value.includes(secret)
  );
  if (looksSecret || matchesConfiguredSecret || /https?:\/\/[^\s/@]+:[^\s/@]+@/i.test(value)) {
    throw new Error(`Cannot export ${label} containing a suspected credential. Remove secrets from the configuration first.`);
  }
  return value;
}
function number(value: unknown, label: string, min: number, max: number, integer = true): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) throw new Error(`Invalid ${label}.`);
  return value;
}
function oneOf<T extends string>(input: unknown, choices: readonly T[], label: string): T {
  if (typeof input !== "string" || !choices.includes(input as T)) throw new Error(`Unsupported ${label}.`);
  return input as T;
}

/** Preserve the selected saved settings. No credentials or arbitrary extra
 * fields are serializable. Historical model IDs are retained (the CLI will
 * truthfully fail if the model was retired); removed modules cannot be exported
 * as though they still work. */
export function validateExportConfig(input: unknown): HarnessConfig {
  const raw = object(input,"harness");
  const model = object(raw.model,"model");
  const budgets = object(raw.budgets,"budgets");
  const options = object(raw.moduleOptions,"module options");
  if (model.baseUrl !== undefined) throw new Error("Custom provider endpoints cannot be exported with the current runtime.");
  if (!Array.isArray(raw.enabledModules) || raw.enabledModules.length > Object.keys(MODULE_REGISTRY).length) {
    throw new Error("Invalid enabled modules.");
  }
  const modules: ModuleId[] = [];
  for (const value of raw.enabledModules) {
    if (typeof value !== "string" || !Object.hasOwn(MODULE_REGISTRY, value)) {
      throw new Error("This saved harness uses a retired or unsupported module. Export a supported configuration instead.");
    }
    const id = value as ModuleId;
    if (modules.includes(id)) throw new Error("Duplicate harness module.");
    modules.push(id);
  }
  const moduleOptions: HarnessConfig["moduleOptions"] = {};
  for (const [id, value] of Object.entries(options)) {
    if (!modules.includes(id as ModuleId)) throw new Error("Unknown or inactive module options.");
    const entry = object(value, "module option");
    const defaults = MODULE_REGISTRY[id as ModuleId].defaultOptions;
    const validated: Record<string, string | number | boolean> = {};
    for (const [key, option] of Object.entries(entry)) {
      if (!Object.hasOwn(defaults,key) || typeof defaults[key] !== typeof option) throw new Error("Unsupported module option.");
      if (typeof option === "string") validated[key] = safeString(option,"module option",500,true);
      else if (typeof option === "number") validated[key] = number(option,"module option",0,100_000,false);
      else if (typeof option === "boolean") validated[key] = option;
      else throw new Error("Unsupported module option.");
    }
    moduleOptions[id] = validated;
  }
  const slug = safeString(raw.slug,"harness slug",80);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) throw new Error("Invalid harness slug.");
  return {
    ...(raw.id === undefined ? {} : {id:safeString(raw.id,"configuration ID",150)}),
    ...(raw.parentSlug === undefined ? {} : {parentSlug:safeString(raw.parentSlug,"parent slug",80)}),
    name: safeString(raw.name,"harness name",120),
    slug,
    description: safeString(raw.description,"description",1000,true),
    version: number(raw.version,"harness version",1,1_000_000),
    systemPrompt: safeString(raw.systemPrompt,"system prompt",12_000),
    model: {
      provider: oneOf(model.provider, ["anthropic","openai","google"],"model provider"),
      modelId: safeString(model.modelId,"model ID",200),
      temperature: number(model.temperature,"temperature",0,2,false),
      maxTokens: number(model.maxTokens,"model token limit",1,8192),
      ...(model.thinkingLevel === undefined ? {} : {thinkingLevel: oneOf(model.thinkingLevel, ["off","minimal","low","medium","high"] as const,"thinking level")}),
    },
    toolExecutionMode: oneOf(raw.toolExecutionMode,["sequential","parallel"],"tool execution mode"),
    enabledModules: modules,
    moduleOptions,
    budgets: {
      maxTurns: number(budgets.maxTurns,"turn budget",1,40),
      maxToolCalls: number(budgets.maxToolCalls,"tool budget",1,80),
      timeoutMs: number(budgets.timeoutMs,"timeout",5000,180_000),
      maxCostUsd: number(budgets.maxCostUsd,"model cost cap",0.01,1.5,false),
    },
  };
}
