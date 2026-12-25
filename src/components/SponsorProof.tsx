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
const fmtTime=(run:LiveRunDoc|null|undefined)=>run?.status==="completed"&&run.metrics.elapsedMs!=null?(run.metrics.elapsedMs/1000).toFixed(1)+"s":"—";
const fmtScore=(run:LiveRunDoc|null|undefined)=>run?.status==="completed"&&hasCompleteGrade(run.evaluation)?`${run.evaluation.passedChecks}/${run.evaluation.totalChecks}`:"—";

export function SponsorLabProof({recent,partners,launching,onLoad,onReplay}:{recent:ArenaExperiment[];partners:PartnerReadiness[];launching:boolean;onLoad:(id:SponsorLabId)=>void;onReplay:(id:string)=>void}) {
  const [selected,setSelected]=useState<SponsorLabId>("browser");
  const lab=SPONSOR_LABS.find(l=>l.id===selected)!;
  const record=recent.find(r=>r._id===lab.record&&r.runMode==="live"&&r.status==="completed");
  const ready=partners.some(p=>p.id===lab.partner&&p.configured)&&partners.some(p=>p.id==="daytona"&&p.configured);
  const hasRecord=!!record&&hasCompleteGrade(record.baselineRun?.evaluation)&&hasCompleteGrade(record.challengerRun?.evaluation);
  const metric=lab.metric==="time"?fmtTime:fmtScore;
  const armValues=[record?.baselineRun,record?.challengerRun].map(r=>hasRecord?(lab.metric==="time"?(r?.metrics.elapsedMs??0):(r?.evaluation?.passedChecks??0)):0);
  const axisMax=lab.metric==="time"?Math.max(1,...armValues):Math.max(1,record?.baselineRun?.evaluation?.totalChecks??0,record?.challengerRun?.evaluation?.totalChecks??0);
  return <section className="sponsor-proof" aria-label="Example experiments">
    <div className="sponsor-proof-kicker"><span>02</span><h2>Try an example</h2><span className={hasRecord?"example-status observed":"example-status"}><i/> {hasRecord?"Recorded evidence":"Example setup"}</span></div>
    <div className="sponsor-tabs" role="group" aria-label="Choose capability">{SPONSOR_LABS.map(l=>{const Icon=ICONS[l.id];return <button key={l.id} aria-pressed={selected===l.id} onClick={()=>setSelected(l.id)} disabled={launching}><Icon size={16}/><span>{l.id==="browser"?"Anchor":l.name}</span></button>})}</div>
    <div className="sponsor-experiment" key={lab.id}>
      <div className="sponsor-experiment-heading"><span className="sponsor-partner-label">{lab.name}</span><strong className="sponsor-question">{lab.title}</strong><p>{lab.hint}</p></div>
      <div className="sponsor-plot" aria-label={lab.metric==="time"?"Elapsed coding time":"Independent checks passed"}>
        <header><span>{lab.metric==="time"?"Elapsed coding time":"Checks passed"}</span><span>{lab.metric==="time"?"Lower is better":"Higher is better"}</span></header>
        {([lab.control,lab.variant] as const).map((name,i)=><div className={"proof-bar proof-bar-"+i} key={name}><div><small><span>{i===0?"A":"B"}</span> {name}</small><b>{metric(i===0?record?.baselineRun:record?.challengerRun)}</b></div><div className="proof-track"><i style={{width:(hasRecord?Math.min(100,Math.max(0,armValues[i]/axisMax*100)):0)+"%"}}/></div></div>)}
      </div>
      <div className="sponsor-hint">{hasRecord?(lab.id==="browser"?("Both "+fmtScore(record?.challengerRun)+" · three devices, one Anchor session"):"Independent checks passed"):"Recorded result unavailable"}{hasRecord&&<span> · single paired run</span>}</div>
    </div>
    <div className="sponsor-actions"><button type="button" className="sponsor-load" disabled={!ready||launching} onClick={()=>onLoad(lab.id)}>Try this <ArrowRight size={15}/></button><button type="button" disabled={launching||!hasRecord} className="sponsor-replay" onClick={()=>onReplay(lab.record)}><Play size={14}/> Replay <ArrowUpRight size={12}/></button></div>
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

type CheckoutMeasure={width:number;horizontalOverflow:boolean;confirmOverflow:boolean;traceClipped:boolean;total:string;receipt:string};
function checkoutReport(run:LiveRunDoc|null){
  try{
    const snap=JSON.parse(run?.uiSnapshotJson??"{}");
    if(snap.taskSlug!=="checkout-release-audit")return null;
    const value=JSON.parse(snap.files?.["report.json"]??"{}");
    return {rows:Array.isArray(value.runs)?value.runs as CheckoutMeasure[]:[]};
  }catch{return null}
}
function CheckoutReleaseEvidence({baseline,challenger,challengerEvents}:{baseline:LiveRunDoc|null;challenger:LiveRunDoc|null;challengerEvents:LiveEventDoc[]}){
  const sweep=challengerEvents.find(e=>{
    if(e.toolName!=="browser_code"||eventOutcome(e)?.ok!==true)return false;
    try{
      const payload=JSON.parse(e.detail.replace(/^Returned \d+ characters · /,""));
      return Array.isArray(payload.results)&&[360,768,1280].every(w=>payload.results.some((r:{width:number;result?:CheckoutMeasure})=>r.width===w&&r.result?.width===w&&r.result.receipt==="Order confirmed"));
    }catch{return false}
  });
  const a=checkoutReport(baseline),b=checkoutReport(challenger);
  if(!a&&!b)return null;
  const arms=[{report:a,run:baseline},{report:b,run:challenger}];
  return <div className="checkout-evidence"><div className="checkout-evidence-title"><strong>Release readiness</strong><small>Simulated checkout · independent Chromium verification</small></div>
    {sweep&&<p className="checkout-sweep-proof"><CheckCircle2 size={13}/> Anchor: one real browser session, three completed checkout journeys</p>}
    <div className="checkout-devices">{[360,768,1280].map((width,i)=>{
      const results=arms.map(({report,run})=>({row:report?.rows.find(r=>r?.width===width),verified:run?.evaluation?.checks.find(c=>c.id==="report-"+width)?.passed===true}));
      const proof=results[1].verified?results[1].row:results[0].verified?results[0].row:undefined;
      const issues=proof?[proof.horizontalOverflow?"Page overflow":null,proof.confirmOverflow?"Action overflow":null,proof.traceClipped?"Receipt clipped":null].filter(Boolean):[];
      return <div key={width} className="checkout-device"><div className="checkout-device-head"><div className={"device-outline device-"+i}/><b>{["Phone","Tablet","Desktop"][i]}</b><small>{width}px</small></div>
        <div className="checkout-device-results">{results.map((r,j)=><span key={j} className={r.verified?"verified":""}>{j===0?"A":"B"} · {r.verified?"Verified":r.row?"Mismatch":"No report"}</span>)}</div>
        <p>{proof?issues.length?issues.join(" · "):"No measured layout issue":"Awaiting measured evidence"}</p>{proof&&<small>Checkout total: {proof.total}</small>}</div>;
    })}</div></div>;
}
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
    <CheckoutReleaseEvidence baseline={baseline} challenger={challenger} challengerEvents={challengerEvents}/>
    <div className="receipt-grid">{rows.map(s=>{const Icon=s.icon;const ok=s.counts.some(c=>c.ok>0),failed=s.counts.some(c=>c.failed>0);return <button key={s.id} type="button" aria-expanded={open===s.id} className={open===s.id?"receipt selected":"receipt"} onClick={()=>setOpen(open===s.id?null:s.id)}><div><Icon size={15}/><strong>{s.name}</strong>{failed?<XCircle size={14} className="receipt-failed"/>:ok?<CheckCircle2 size={14} className="receipt-ok"/>:<CircleDashed size={14}/>}</div><small>{s.verb}</small><span className="receipt-ab">{s.id==="mastra"?<b>{ok?"Pair complete":"Pair pending"}</b>:<><b>A {s.counts[0].ok}</b><b>B {s.counts[1].ok}</b></>}{failed&&<em>{s.counts[0].failed+s.counts[1].failed} failed</em>}</span></button>})}</div>
    {selected&&<div className="receipt-expanded"><div><b>{selected.name}</b> · {selected.desc}</div>{selected.id==="convex"?<p>These counts are the actual loaded trace events from each persisted Convex lane.</p>:<div className="receipt-evidence-lanes">{selected.counts.map((c,i)=><div key={i}><strong>{i===0?"Baseline":"Challenger"} · {c.ok} successful, {c.failed} failed</strong>{c.events.slice(-3).map(e=><p key={e._id}>{e.title.slice(0,140)}<small>{e.detail.slice(0,150)}</small></p>)}{c.events.length===0&&<p>No observed operation in loaded events.</p>}</div>)}</div>}
    </div>}
    {browserModePair&&browserSizes.every(s=>s!==null)&&<div className="receipt-checks"><b>Successful browser output returned to model</b><span>Snapshot: {browserSizes[0]?.toLocaleString()} chars</span><span>Code: {browserSizes[1]?.toLocaleString()} chars</span></div>}
    {changes.length>0&&<div className="receipt-checks"><b>Challenger recovered {changes.length} check{changes.length===1?"":"s"}</b>{changes.slice(0,4).map(n=><span key={n}><CheckCircle2 size={12}/>{n}</span>)}</div>}
    <p className="receipt-note">Worker-recorded operations, not just enabled modules. A = baseline, B = challenger. Click a receipt to inspect evidence.</p>
  </section>
}
