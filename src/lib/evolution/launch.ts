import type { HarnessConfig, ModuleId } from "../types/harness";
import { validateHarness, validateLaunch } from "../security/launch-validation";
import { MODULE_REGISTRY } from "../modules/registry";
import { getTaskBySlug } from "../challenges/catalog";
import { freezeTask, harnessFingerprint, runtimeFingerprint } from "./fingerprint";
import type { Objective } from "./policy";

export const EVOLUTION_TASKS = ["react-kanban-bugfix","billing-idempotency-regression","config-resolution-navigation","queue-recovery-holdout"] as const;
export function validateStudy(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid Evolution request.");
  const raw = input as Record<string,unknown>;
  if (raw.authorize !== true) throw new Error("Explicit paid study authorization is required.");
  if (raw.providerKeys !== undefined || raw.apiKey !== undefined) throw new Error("Evolution requires a configured server model; BYOK is not persisted.");
  const baseline = validateHarness(raw.baseline);
  // Shared time envelope across all tasks, including the Kanban visual grader.
  baseline.budgets.timeoutMs = Math.min(120_000,baseline.budgets.timeoutMs);
  if(!process.env.DAYTONA_API_KEY?.trim()) throw new Error("Evolution requires configured Daytona sandboxes.");
  const taskInput=(value:unknown)=>{
    if(typeof value!=="string"||!EVOLUTION_TASKS.includes(value as typeof EVOLUTION_TASKS[number])) throw new Error("Choose a frozen coding benchmark.");
    const task=getTaskBySlug(value); if(!task)throw new Error("Frozen benchmark unavailable.");
    return freezeTask(task);
  };
  const training = taskInput(raw.trainingTaskSlug), holdout=taskInput(raw.holdoutTaskSlug);
  if(training.slug==="queue-recovery-holdout")throw new Error("The reserved queue challenge is for held-out validation only.");
  if(training.slug===holdout.slug)throw new Error("Training and held-out task must be distinct.");
  const objective=raw.objective as Objective;
  if(!["correctness","cost","latency"].includes(objective))throw new Error("Choose a supported objective.");
  if(!Array.isArray(raw.modules)||raw.modules.length<1||raw.modules.length>5||
    raw.modules.some(id=>typeof id!=="string"||!Object.hasOwn(MODULE_REGISTRY,id))||
    new Set(raw.modules).size!==raw.modules.length||raw.modules.some(id=>baseline.enabledModules.includes(id)))
    throw new Error("Choose 1–5 distinct modules not present in your initial harness.");
  const modules=raw.modules as ModuleId[];
  for(const id of [...baseline.enabledModules,...modules]){
    if(MODULE_REGISTRY[id].envVarsRequired.some(env=>!process.env[env]?.trim())) throw new Error("Module not configured: "+id);
  }
  const rounds=raw.rounds,budgetUsd=raw.budgetUsd;
  const pairReserveUsd=Math.ceil(2*baseline.budgets.maxCostUsd*1e6)/1e6;
  if(typeof rounds!=="number"||!Number.isInteger(rounds)||rounds<1||rounds>5||rounds>modules.length||
     typeof budgetUsd!=="number"||!Number.isFinite(budgetUsd)||budgetUsd>15||budgetUsd+1e-8<(rounds+1)*pairReserveUsd)
    throw new Error("Reserve two lane cost caps for each training round and the final held-out pair (maximum $15 estimated model budget).");
  const baselineJson=JSON.stringify(baseline);
  return {baselineJson,runtimeFingerprint:runtimeFingerprint(),initialFingerprint:harnessFingerprint(baseline),training,holdout,modules,rounds,budgetUsd,pairReserveUsd,objective};
}
export function proposeModule(base:HarnessConfig,module:ModuleId,index:number):HarnessConfig {
  if(!Object.hasOwn(MODULE_REGISTRY,module)||base.enabledModules.includes(module))throw new Error("Invalid Evolution module proposal.");
  const candidate=structuredClone(base);
  candidate.name=base.name.slice(0,86)+" + "+MODULE_REGISTRY[module].shortLabel;
  candidate.slug=base.slug.slice(0,48)+"-e"+(index+1)+"-"+module;
  candidate.version=Math.min(1_000_000,base.version+1);
  candidate.enabledModules.push(module);
  candidate.moduleOptions[module]={...MODULE_REGISTRY[module].defaultOptions};
  return candidate;
}
export function validatePair(taskSlug:string,baseline:HarnessConfig,challenger:HarnessConfig){
  return validateLaunch({taskSlug,baseline,challenger,sandboxBackend:"daytona",memoryMode:"cold",publishDemo:false});
}
