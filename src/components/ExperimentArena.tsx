"use client";

import { ArrowRight, ArrowUpRight, ChevronDown, Play, Settings2, Plus, Check, FlaskConical, RotateCcw } from "lucide-react";
import { useState } from "react";
import { SPONSOR_LABS, type SponsorLabId } from "@/lib/modules/sponsor-labs";
import type { ConfigDiffItem, HarnessConfig, ModuleId, PartnerReadiness, SandboxBackend } from "@/lib/types/harness";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import type { LiveRunDoc } from "@/components/RunLane";

export interface ArenaTask {
  slug: string; title: string; category: string; difficulty: string; description: string;
  snapshotHash: string; recommendedModules: ModuleId[];
}
export interface ArenaExperiment {
  _id: string; title: string; taskSlug: string; runMode: string; status: string; sandboxBackend: string;
  baselineRun: LiveRunDoc | null; challengerRun: LiveRunDoc | null; changedVariables?: ConfigDiffItem[];
}
const TASK_NAMES: Record<string, string> = {
  "checkout-release-audit": "Test a checkout before release",
  "responsive-incident-dashboard": "Repair an incident dashboard",
  "react-kanban-bugfix": "Fix a broken Kanban board",
  "firecrawl-buildbreak-spec": "Implement an external specification",
  "react-kanban-memory-followup": "Remember the architecture",
  "frontend-forge-build": "Build a launch event page",
  "clinic-accessibility-repair": "Repair an accessible booking flow",
};
const TASK_SUMMARIES: Record<string,string> = {
  "checkout-release-audit":"Verify checkout across phone, tablet and desktop.",
  "responsive-incident-dashboard":"Fix filtering, dialogs and responsive layout.",
  "react-kanban-bugfix":"Repair filtering, card layout and board transitions.",
  "firecrawl-buildbreak-spec":"Turn live documentation into a working validator.",
  "react-kanban-memory-followup":"Implement undo/redo using prior architecture decisions.",
  "frontend-forge-build":"Build a responsive, interactive event landing page.",
  "clinic-accessibility-repair":"Repair keyboard, form and mobile booking behavior.",
};
const SPONSOR_ORDER: ModuleId[] = ["anchor_browser", "firecrawl_docs", "supermemory"];
const FEATURE_ORDER: ModuleId[] = [...SPONSOR_ORDER, "verification_loop", "code_search"];
const orderedIds = [...FEATURE_ORDER,...MODULE_LIST.map(m=>m.id).filter(id=>!FEATURE_ORDER.includes(id))];
const SHORT: Partial<Record<ModuleId,string>> = {
  anchor_browser:"Inspect the running UI", firecrawl_docs:"Fetch live documentation",
  supermemory:"Recall project decisions", verification_loop:"Run checks and retry", code_search:"Find relevant source",
};
const modelName = (h: HarnessConfig) => PROVIDER_MODELS[h.model.provider]?.find(m=>m.id===h.model.modelId)?.label ?? h.model.modelId;
export function taskDisplayName(slug: string, fallback: string) { return TASK_NAMES[slug] ?? fallback; }
export function moduleTitle(id: string) { return MODULE_LIST.find(m=>m.id===id)?.shortLabel ?? id; }

function metricFor(lab: typeof SPONSOR_LABS[number], record: ArenaExperiment|undefined) {
  const a=record?.baselineRun,b=record?.challengerRun;
  if(!a||!b||a.status!=="completed"||b.status!=="completed"||!hasCompleteGrade(a.evaluation)||!hasCompleteGrade(b.evaluation)||a.evaluation.evaluatorVersion!==b.evaluation.evaluatorVersion||a.evaluation.totalChecks!==b.evaluation.totalChecks)return null;
  if(lab.metric==="time"&&a.metrics.elapsedMs!=null&&b.metrics.elapsedMs!=null){
    return { values:[(a.metrics.elapsedMs/1000).toFixed(1)+"s",(b.metrics.elapsedMs/1000).toFixed(1)+"s"], note:`Both ${b.evaluation.passedChecks}/${b.evaluation.totalChecks} checks` };
  }
  return {values:[`${a.evaluation.passedChecks}/${a.evaluation.totalChecks}`,`${b.evaluation.passedChecks}/${b.evaluation.totalChecks}`],note:"Checks passed"};
}

export function ExperimentArena({
  tasks, selectedTaskSlug, baseline, challenger, partners, sandboxBackend, configDiff,
  recent, loading, launching, launchReady, authenticated, isolatedModule, publishDemo, onPublishDemo, onStudy, onChooseTask, onToggleModule,
  onIsolateModule, onLaunch, onConfigure, onModelKeys, onOpenExperiment, onPartners, onSponsorLab, onCustomize, onCopyHarness, onResetHarness, customReady, customTitle,
}: {
  tasks: ArenaTask[]; selectedTaskSlug: string; baseline: HarnessConfig; challenger: HarnessConfig; partners: PartnerReadiness[];
  sandboxBackend: SandboxBackend; configDiff: ConfigDiffItem[]; recent: ArenaExperiment[]; loading: boolean; launching: boolean;
  launchReady: boolean; authenticated: boolean; isolatedModule: ModuleId | null; publishDemo: boolean;
  onPublishDemo: (publish: boolean) => void; onStudy: () => void; onChooseTask: (slug: string) => void;
  onToggleModule: (role:"baseline"|"challenger",id:ModuleId) => void; onIsolateModule: (id:ModuleId) => void;
  onLaunch:()=>void; onConfigure:()=>void; onModelKeys:()=>void; onOpenExperiment:(id:string)=>void; onPartners:()=>void;
  onSponsorLab:(id:SponsorLabId)=>void; onCustomize:(role:"baseline"|"challenger")=>void; onCopyHarness:()=>void;
  onResetHarness:(role:"baseline"|"challenger")=>void; customReady:boolean; customTitle:string;
}) {
  const activeTask=tasks.find(t=>t.slug===selectedTaskSlug);
  const [allModules,setAllModules]=useState(false);
  const [optionsOpen,setOptionsOpen]=useState(false);
  const ready=(id:ModuleId)=>{const mod=MODULE_LIST.find(m=>m.id===id);return !mod?.partnerId||partners.some(p=>p.id===mod.partnerId&&p.configured);};
  const activeIds=new Set([...baseline.enabledModules,...challenger.enabledModules]);
  const ids=[...new Set([...FEATURE_ORDER,...activeIds])];
  const visible=(allModules?orderedIds:ids).map(id=>MODULE_LIST.find(m=>m.id===id)!).filter(Boolean);
  const canLaunch=(!!activeTask||customReady)&&authenticated&&launchReady&&!launching;
  const readyCount=partners.filter(p=>p.configured).length;
  const roles=["baseline","challenger"] as const;
  return <main id="main-content" className={`lab4 ${allModules||optionsOpen||visible.length>FEATURE_ORDER.length?"lab4-expanded":"lab4-compact"}`}>
    <div className="lab4-heading">
      <div><h1>New experiment</h1><p>Same coding task. Two agents. Find what works.</p></div>
      <button className="lab4-text-action" onClick={onModelKeys}><Settings2 size={15}/> Models &amp; API keys</button>
    </div>
    <div className="lab4-body">
      <section className="lab4-workspace demo-workbench" aria-label="Build an experiment">
        <div className="lab4-task">
          <label htmlFor="demo-task">Task</label>
          <select id="demo-task" value={selectedTaskSlug} onChange={e=>onChooseTask(e.target.value)} disabled={loading||launching}>
            {loading&&<option value={selectedTaskSlug}>Loading tasks…</option>}
            {!loading&&tasks.length===0&&<option value={selectedTaskSlug}>No challenges available</option>}
            {tasks.map(t=><option key={t.slug} value={t.slug}>{taskDisplayName(t.slug,t.title)}</option>)}
            <option value="custom">Custom task…</option>
          </select>
          <button className="lab4-text-action lab4-task-detail" onClick={onConfigure}>Details <ArrowUpRight size={13}/></button>
        </div>
        {(activeTask||customReady)&&<p className="lab4-task-description">{activeTask ? TASK_SUMMARIES[activeTask.slug]??activeTask.description : customTitle}</p>}
        <div className="lab4-matrix">
          <div className="lab4-matrix-head"><div className="lab4-feature-head"><span>Configuration</span><small className="lab4-core-inline" title="Included Pi tools: read, write, edit, bash"><Check size={11}/> Pi core included</small><button className="lab4-text-action" onClick={onCopyHarness} disabled={launching}>Copy A → B</button></div>
            {roles.map((role,i)=>{const h=i===0?baseline:challenger;return <div className="lab4-arm" key={role}>
              <div className="lab4-arm-title"><span className={"lab4-letter "+(i===0?"a":"b")}>{i===0?"A":"B"}</span><strong>Harness {i+1}</strong><button title={"Reset "+(i===0?"Harness 1":"Harness 2")+" modules"} aria-label={"Reset Harness "+(i+1)+" modules"} className="lab4-icon" onClick={()=>onResetHarness(role)} disabled={launching}><RotateCcw size={13}/></button></div>
              <button className="lab4-text-action lab4-arm-model" onClick={onModelKeys}>{modelName(h)} <ChevronDown size={12}/></button>
            </div>})}
          </div>
          {visible.map(m=><div className={"lab4-row "+(baseline.enabledModules.includes(m.id)!==challenger.enabledModules.includes(m.id)?"different":"")} key={m.id} data-partner={SPONSOR_ORDER.includes(m.id)?m.partnerId:undefined}>
            <div className="lab4-feature"><strong>{m.shortLabel}</strong><small>{SHORT[m.id]??m.effectSummary}</small></div>
            {roles.map((role,i)=>{const h=i===0?baseline:challenger;const selected=h.enabledModules.includes(m.id);const configured=ready(m.id);return <div className="lab4-cell" key={role}>
              <button type="button" className={"lab4-switch "+(selected?"on":"")} role="switch" aria-label={`Harness ${i+1}: ${m.shortLabel}`} aria-checked={selected} disabled={launching||(!configured&&!selected)} title={!configured?"Provider not configured":m.effectSummary} onClick={()=>onToggleModule(role,m.id)}><span/></button>
            </div>})}
          </div>)}
          <div className="lab4-row lab4-matrix-foot"><button className="lab4-text-action" aria-expanded={allModules} onClick={()=>setAllModules(v=>!v)}>{allModules?"Show fewer":"All "+MODULE_LIST.length+" modules"} <ChevronDown size={13}/></button>
            {roles.map((role,i)=><div className="lab4-cell" key={role}><button className="lab4-text-action" onClick={()=>onCustomize(role)} disabled={launching}><Settings2 size={13}/> <span>Settings</span><span className="sr-only"> for Harness {i+1}</span></button></div>)}
          </div>
        </div>
        <div className="lab4-launch">
          <div><div className="lab4-diff"><span className={configDiff.length===1?"lab4-diff-dot matched":"lab4-diff-dot"}/>{configDiff.length===0?"Identical configurations":configDiff.length===1?"1 configuration difference":`${configDiff.length} configuration differences`}</div>
            <button className="lab4-text-action" onClick={()=>setOptionsOpen(v=>!v)} aria-expanded={optionsOpen}>{sandboxBackend} · Experiment options <ChevronDown size={13}/></button></div>
          <button className="lab4-run" disabled={!canLaunch} onClick={onLaunch}><Play size={15} fill="currentColor"/> {launching?"Starting…":!authenticated?"Preparing session…":!launchReady?"Check configuration":"Run comparison"} <span aria-hidden="true">→</span></button>
        </div>
        {optionsOpen&&<div className="lab4-options">
          <label><input type="checkbox" checked={publishDemo} onChange={e=>onPublishDemo(e.target.checked)}/> Publish seeded comparison</label>
          <button className="lab4-text-action" onClick={onConfigure}><Settings2 size={14}/> Task, VM &amp; memory options</button>
          <span>Estimated model budget: ${(baseline.budgets.maxCostUsd+challenger.budgets.maxCostUsd).toFixed(2)} per pair, plus partner &amp; VM usage.</span>
          <div className="lab4-isolate"><label htmlFor="isolate-module">Isolate a module</label><select id="isolate-module" value={isolatedModule??""} onChange={e=>{if(e.target.value)onIsolateModule(e.target.value as ModuleId);}}><option value="">Choose</option>{MODULE_LIST.filter(m=>ready(m.id)).map(m=><option key={m.id} value={m.id}>{m.shortLabel}</option>)}</select>{isolatedModule&&<button className="lab4-text-action" disabled={!canLaunch} onClick={onStudy}>Run 3-pair study <ArrowRight size={14}/></button>}</div>
        </div>}
      </section>
      <aside className="lab4-examples" aria-label="Example experiments">
        <header><h2>Start from an example</h2><p>Real recorded comparisons</p></header>
        {SPONSOR_ORDER.map(id=>SPONSOR_LABS.find(lab=>lab.module===id)!).map(lab=>{
          const record=recent.find(r=>r._id===lab.record&&r.runMode==="live"&&r.status==="completed");
          const metric=metricFor(lab,record);
          const available=partners.some(p=>p.id===lab.partner&&p.configured)&&partners.some(p=>p.id==="daytona"&&p.configured);
          return <article key={lab.id} className="lab4-example" data-partner={lab.partner}>
            <div className="lab4-example-provider">{lab.name}</div>
            <h3>{lab.title}</h3>
            {metric?<><div className="lab4-example-metric"><span>{metric.values[0]}</span><ArrowRight size={15}/><strong>{metric.values[1]}</strong></div><small>{metric.note}</small></>:<small>Recorded result unavailable</small>}
            <div className="lab4-example-actions"><button disabled={!available||launching} onClick={()=>onSponsorLab(lab.id)}><Plus size={13}/> Use setup</button><button disabled={!metric||launching} onClick={()=>onOpenExperiment(lab.record)}><Play size={12}/> Replay</button></div>
          </article>;
        })}
        <button className="lab4-text-action lab4-integrations" onClick={onPartners}><FlaskConical size={14}/> Integrations · {readyCount} configured <ArrowUpRight size={12}/></button>
      </aside>
    </div>
    <footer className="lab4-footer"><span>Independent evaluation · Isolated workspaces · Live traces</span><button className="lab4-text-action" onClick={onPartners}>Powered by Convex &amp; partners <ArrowUpRight size={12}/></button></footer>
  </main>
}
