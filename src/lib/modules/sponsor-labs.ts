import { createBaselineHarness, MODULE_REGISTRY } from "./registry";
import type { HarnessConfig, MemoryMode, ModuleId, PartnerId } from "@/lib/types/harness";

export const SPONSOR_LABS = [
  { id:"docs", partner:"firecrawl", name:"Firecrawl", title:"Read the real spec", task:"firecrawl-buildbreak-spec", module:"firecrawl_docs", memoryMode:"cold", record:"j572m50jf4c7hh4x5b577h7rfs8mqnk5", control:"Shell only", variant:"Live docs", metric:"checks", hint:"Live rules → working validator" },
  { id:"memory", partner:"supermemory", name:"Supermemory", title:"Recall team decisions", task:"react-kanban-memory-followup", module:"supermemory", memoryMode:"warm", record:"j57dwrwbsy7vaw17p4sct0hbn18mpxnk", control:"No memory", variant:"Warm archive", metric:"checks", hint:"Seeded ADR archive → history & shortcuts" },
  { id:"browser", partner:"anchorbrowser", name:"Anchor Browser", title:"Debug an interactive UI", task:"responsive-incident-dashboard", module:"anchor_browser", memoryMode:"cold", record:"j575726e5krpst0r6v79y9h1n98mpg8s", control:"Snapshot", variant:"DOM code", metric:"checks", hint:"Mobile layout, filters and dialog · 10 Chromium checks" },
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
    moduleOptions:Object.fromEntries(modules.map(module=>[module,{...MODULE_REGISTRY[module].defaultOptions,...(module==="anchor_browser"&&inspectionMode!==undefined?{inspectionMode,viewportWidth:390,viewportHeight:844}:{})}]))
  });
  return {
    task:lab.task,memoryMode:lab.memoryMode,
    baseline:configure(lab.control,"sponsor-lab-control",id==="browser"?[lab.module]:[],0),
    challenger:configure(lab.variant,"sponsor-lab-variant",[lab.module],id==="browser"?1:undefined),
  };
}
