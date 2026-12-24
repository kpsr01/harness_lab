import { createBaselineHarness, MODULE_REGISTRY } from "./registry";
import type { HarnessConfig, MemoryMode, ModuleId, PartnerId } from "@/lib/types/harness";

export const SPONSOR_LABS = [
  { id:"docs", partner:"firecrawl", name:"Firecrawl", title:"Read the real spec", task:"firecrawl-buildbreak-spec", module:"firecrawl_docs", memoryMode:"cold", record:"j572m50jf4c7hh4x5b577h7rfs8mqnk5", control:"Shell only", variant:"Live docs", metric:"checks", hint:"Live rules → working validator" },
  { id:"memory", partner:"supermemory", name:"Supermemory", title:"Recall team decisions", task:"react-kanban-memory-followup", module:"supermemory", memoryMode:"warm", record:"j57dwrwbsy7vaw17p4sct0hbn18mpxnk", control:"No memory", variant:"Warm archive", metric:"checks", hint:"Seeded ADR archive → history & shortcuts" },
  { id:"browser", partner:"anchorbrowser", name:"Anchor Browser", title:"Test a checkout before release", task:"checkout-release-audit", module:"anchor_browser", memoryMode:"cold", record:"j576q1v0k84ycmf0c2y7g6309d8mqqgx", control:"Vanilla", variant:"Anchor Browser", metric:"time", hint:"One checkout journey · three real viewport sizes" },
] as const satisfies readonly {id:string;partner:PartnerId;name:string;title:string;task:string;module:ModuleId;memoryMode:MemoryMode;record:string;control:string;variant:string;metric:"checks"|"time";hint:string}[];
export type SponsorLabId = typeof SPONSOR_LABS[number]["id"];

export function createSponsorLab(id:SponsorLabId) {
  const lab=SPONSOR_LABS.find(l=>l.id===id);
  if(!lab) throw new Error("Unknown sponsor lab");
  const base=createBaselineHarness();
  base.model={provider:"anthropic",modelId:"claude-haiku-5-5",temperature:0,maxTokens:4096,thinkingLevel:"off"};
  base.budgets={maxTurns:16,maxToolCalls:36,timeoutMs:120_000,maxCostUsd:0.10};
  const configure=(name:string,slug:string,modules:ModuleId[],inspectionMode?:number):HarnessConfig=>({
    ...base,name,slug,enabledModules:modules,model:{...base.model},budgets:{...base.budgets},
    moduleOptions:Object.fromEntries(modules.map(module=>[module,{...MODULE_REGISTRY[module].defaultOptions,...(module==="anchor_browser"&&inspectionMode!==undefined?{inspectionMode,viewportWidth:360,viewportHeight:844}:{})}]))
  });
  return {
    task:lab.task,memoryMode:lab.memoryMode,
    baseline:configure(lab.control,"sponsor-lab-control",[]),
    challenger:configure(lab.variant,"sponsor-lab-variant",[lab.module],id==="browser"?1:undefined),
  };
}
