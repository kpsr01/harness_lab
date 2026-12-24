"use client";
import { useState } from "react";
import { ArrowRight, ArrowUpRight, BookOpen, Brain, CheckCircle2, CircleDashed, Database, GitFork, Globe, Play, Server, XCircle } from "lucide-react";
import type { ArenaExperiment } from "./ExperimentArena";
import type { PartnerReadiness } from "@/lib/types/harness";
import { SPONSOR_LABS, type SponsorLabId } from "@/lib/modules/sponsor-labs";
import type { LiveEventDoc,LiveRunDoc } from "./RunLane";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { eventOutcome } from "@/lib/partners/public-evidence";
import "./sponsor-proof.css";

const ICONS={docs:BookOpen,memory:Brain,browser:Globe};
const fmtScore=(run:LiveRunDoc|null|undefined)=>run?.status==="completed"&&hasCompleteGrade(run.evaluation)?`${run.evaluation.passedChecks}/${run.evaluation.totalChecks}`:"—";

export function SponsorLabProof({recent,partners,launching,onLoad,onReplay}:{recent:ArenaExperiment[];partners:PartnerReadiness[];launching:boolean;onLoad:(id:SponsorLabId)=>void;onReplay:(id:string)=>void}) {
  const [selected,setSelected]=useState<SponsorLabId>("memory");
  const lab=SPONSOR_LABS.find(l=>l.id===selected)!;
  const record=recent.find(r=>r._id===lab.record&&r.runMode==="live"&&r.status==="completed");
  const ready=partners.some(p=>p.id===lab.partner&&p.configured)&&partners.some(p=>p.id==="daytona"&&p.configured);
  // Frozen actual successful response lengths from the linked public incident-desk
  // comparison. Show only when that exact completed, graded record is loaded.
  // Live/replay receipts independently derive counts from worker event details.
  const incidentOutput=lab.id==="browser"&&record?["18.7k","1.6k"]:null;
  const hasRecord=!!record&&hasCompleteGrade(record.baselineRun?.evaluation)&&hasCompleteGrade(record.challengerRun?.evaluation);
  return <section className="sponsor-proof" aria-label="Example experiments">
    <div className="sponsor-proof-kicker"><span><i/> TRY AN EXPERIMENT</span><span>01 VARIABLE</span></div>
    <div className="sponsor-tabs" role="group" aria-label="Choose capability">{SPONSOR_LABS.map(l=>{const Icon=ICONS[l.id];return <button key={l.id} aria-pressed={selected===l.id} onClick={()=>setSelected(l.id)} disabled={launching}><Icon size={14}/><span>{l.id==="browser"?"Anchor":l.name}</span></button>})}</div>
    <strong className="sponsor-question">{lab.title}</strong>
    <div className="sponsor-metrics"><div><small>{lab.control}</small><b>{incidentOutput?.[0]??fmtScore(record?.baselineRun)}</b></div><ArrowRight size={17}/><div><small>{lab.variant}</small><b>{incidentOutput?.[1]??fmtScore(record?.challengerRun)}</b></div></div>
    <div className="sponsor-hint">{hasRecord?(lab.id==="browser"?`Successful browser output (chars) · checks ${fmtScore(record?.baselineRun)} → ${fmtScore(record?.challengerRun)}`:"Independent checks passed"):lab.hint}{hasRecord&&<span> · recorded run</span>}</div>
    <div className="sponsor-actions"><button type="button" className="sponsor-load" disabled={!ready||launching} onClick={()=>onLoad(lab.id)}>Try this <ArrowRight size={14}/></button><button type="button" disabled={launching||!hasRecord} className="sponsor-replay" onClick={()=>onReplay(lab.record)}><Play size={13}/> Replay <ArrowUpRight size={12}/></button></div>
  </section>
}

const SPONSORS=[
  {id:"convex",name:"Convex",icon:Database,verb:"Persisted trace",desc:"Reactive run state"},
  {id:"daytona",name:"Daytona",icon:Server,verb:"Isolated VMs",desc:"Separate workspaces"},
  {id:"mastra",name:"Mastra",icon:GitFork,verb:"Paired workflow",desc:"Orchestration"},
  {id:"firecrawl",name:"Firecrawl",icon:BookOpen,verb:"Docs retrieval",desc:"Real scrape or search"},
  {id:"supermemory",name:"Supermemory",icon:Brain,verb:"Memory operations",desc:"Stored and recalled"},
  {id:"anchorbrowser",name:"Anchor Browser",icon:Globe,verb:"Browser operations",desc:"Real Chromium inspection"},
] as const;

export function SponsorReceipts({baseline,challenger,baselineEvents,challengerEvents,legacyReplay,running}:{baseline:LiveRunDoc|null;challenger:LiveRunDoc|null;baselineEvents:LiveEventDoc[];challengerEvents:LiveEventDoc[];legacyReplay:boolean;running:boolean}) {
  const [open,setOpen]=useState<string|null>(null);
  if(legacyReplay)return null;
  const lanes=[{run:baseline,events:baselineEvents},{run:challenger,events:challengerEvents}];
  const rows=SPONSORS.map(s=>{
    const counts=lanes.map(l=>{
      const relevant=l.events.filter(e=>eventOutcome(e)?.partner===s.id);
      const ok=relevant.filter(e=>eventOutcome(e)?.ok).length;
      return {ok,failed:relevant.length-ok,events:relevant};
    });
    if(s.id==="convex")return {...s,counts:lanes.map(l=>({ok:l.events.length,failed:0,events:[] as LiveEventDoc[]})),enabled:true};
    const module=s.id==="firecrawl"?"firecrawl_docs":s.id==="supermemory"?"supermemory":s.id==="anchorbrowser"?"anchor_browser":null;
    const enabled=s.id==="daytona"?lanes.some(l=>l.run?.sandboxBackend==="daytona"):s.id==="mastra"||!!module&&lanes.some(l=>l.run?.enabledModules.includes(module));
    return {...s,counts,enabled:enabled||counts.some(c=>c.ok+c.failed>0)};
  }).filter(s=>s.enabled);
  const passed=rows.filter(s=>s.counts.some(c=>c.ok>0)).length;
  const selected=rows.find(s=>s.id===open);
  const browserSizes=lanes.map(l=>{
    const outcomes=l.events.filter(e=>e.kind==="browser"&&eventOutcome(e)?.partner==="anchorbrowser"&&eventOutcome(e)?.ok);
    const sizes=outcomes.map(e=>/^Returned (\d+) characters · /.exec(e.detail)?.[1]);
    return outcomes.length&&sizes.every(s=>s!==undefined)?sizes.reduce((sum,s)=>sum+Number(s),0):null;
  });
  const browserModePair=baselineEvents.some(e=>e.toolName==="browser_inspect"&&e.kind==="browser")&&challengerEvents.some(e=>e.toolName==="browser_code"&&e.kind==="browser");
  const a=baseline?.evaluation,b=challenger?.evaluation;
  const changes=hasCompleteGrade(a)&&hasCompleteGrade(b)&&a.evaluatorVersion===b.evaluatorVersion
    ? b.checks.filter(c=>c.passed&&!a.checks.find(x=>x.id===c.id)?.passed).map(c=>c.name):[];
  return <section className="sponsor-receipts" aria-label="Partner execution receipts">
    <header><div><span className="research-label">PARTNER RECEIPTS</span><h3>See what actually ran.</h3></div><span className="sponsor-count">{passed}/{rows.length} observed{running?" · streaming":""}</span></header>
    <div className="receipt-grid">{rows.map(s=>{const Icon=s.icon;const ok=s.counts.some(c=>c.ok>0),failed=s.counts.some(c=>c.failed>0);return <button key={s.id} type="button" aria-expanded={open===s.id} className={open===s.id?"receipt selected":"receipt"} onClick={()=>setOpen(open===s.id?null:s.id)}><div><Icon size={15}/><strong>{s.name}</strong>{failed?<XCircle size={14} className="receipt-failed"/>:ok?<CheckCircle2 size={14} className="receipt-ok"/>:<CircleDashed size={14}/>}</div><small>{s.verb}</small><span className="receipt-ab">{s.id==="mastra"?<b>{ok?"Pair complete":"Pair pending"}</b>:<><b>A {s.counts[0].ok}</b><b>B {s.counts[1].ok}</b></>}{failed&&<em>{s.counts[0].failed+s.counts[1].failed} failed</em>}</span></button>})}</div>
    {selected&&<div className="receipt-expanded"><div><b>{selected.name}</b> · {selected.desc}</div>{selected.id==="convex"?<p>These counts are the actual loaded trace events from each persisted Convex lane.</p>:<div className="receipt-evidence-lanes">{selected.counts.map((c,i)=><div key={i}><strong>{i===0?"Baseline":"Challenger"} · {c.ok} successful, {c.failed} failed</strong>{c.events.slice(-3).map(e=><p key={e._id}>{e.title.slice(0,140)}<small>{e.detail.slice(0,150)}</small></p>)}{c.events.length===0&&<p>No observed operation in loaded events.</p>}</div>)}</div>}
    </div>}
    {browserModePair&&browserSizes.every(s=>s!==null)&&<div className="receipt-checks"><b>Successful browser output returned to model</b><span>Snapshot: {browserSizes[0]?.toLocaleString()} chars</span><span>Code: {browserSizes[1]?.toLocaleString()} chars</span></div>}
    {changes.length>0&&<div className="receipt-checks"><b>Challenger recovered {changes.length} check{changes.length===1?"":"s"}</b>{changes.slice(0,4).map(n=><span key={n}><CheckCircle2 size={12}/>{n}</span>)}</div>}
    <p className="receipt-note">Worker-recorded operations, not just enabled modules. A = baseline, B = challenger. Click a receipt to inspect evidence.</p>
  </section>
}
