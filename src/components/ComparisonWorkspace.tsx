"use client";

import { useState } from "react";
import { Check, X, Minus, ChevronDown } from "lucide-react";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { RunLane, type LiveRunDoc, type LiveEventDoc } from "./RunLane";
import { SideBySideUiPreview, isVisualTask } from "./SideBySideUiPreview";

type Pane = "activity" | "verification" | "workspace";

function VerificationMatrix({baseline,challenger}:{baseline:LiveRunDoc|null;challenger:LiveRunDoc|null}) {
  const [expanded,setExpanded]=useState(false);
  const a=baseline?.status==="completed"&&hasCompleteGrade(baseline.evaluation)?baseline.evaluation:null;
  const b=challenger?.status==="completed"&&hasCompleteGrade(challenger.evaluation)?challenger.evaluation:null;
  const checksA=a?.checks??[], checksB=b?.checks??[];
  const merged=[...new Set([...checksA.map(c=>c.id),...checksB.map(c=>c.id)])].map(id=>({id,a:checksA.find(c=>c.id===id),b:checksB.find(c=>c.id===id)}));
  const rank=(row:typeof merged[number])=>row.a?.passed!==row.b?.passed?0:row.a?.passed===false?1:2;
  const sorted=merged.sort((x,y)=>rank(x)-rank(y));
  const visible=expanded?sorted:sorted.slice(0,4);
  const status=(check:typeof checksA[number]|undefined)=>check?<span className={"cmp-check-status "+(check.passed?"pass":"fail")}>{check.passed?<Check size={13}/>:<X size={13}/>}<span>{check.passed?"Pass":"Fail"}</span></span>:<span className="cmp-check-status missing"><Minus size={13}/><span>—</span></span>;
  if(!a&&!b)return <p className="cmp-empty" role="status">Independent checks will appear when each harness finishes.</p>;
  return <div className="cmp-verification">
    <div className="cmp-verification-intro"><strong>Independent checks</strong><span>{a&&b&&a.evaluatorVersion===b.evaluatorVersion?a.evaluatorVersion:"Evaluator results by lane"}</span></div>
    {(a&&b&&a.evaluatorVersion!==b.evaluatorVersion)&&<p className="cmp-grade-warning">Different evaluator versions. Individual results are shown, not a comparable score.</p>}
    <div className="cmp-verify-head"><span>Check</span><span>Harness 1</span><span>Harness 2</span></div>
    {visible.map(row=><details className="cmp-check-row" key={row.id}>
      <summary><span className="cmp-check-name"><ChevronDown size={12}/>{row.a?.name??row.b?.name??row.id}</span>{status(row.a)}{status(row.b)}</summary>
      <div className="cmp-check-details">{([row.a,row.b]).map((check,i)=><div key={i}><b>Harness {i+1}</b>{check?<><span>{check.category} · {check.durationMs}ms</span><p>{check.detail}</p></>:<p>No recorded check.</p>}</div>)}</div>
    </details>)}
    {merged.length>4&&<button className="cmp-show-checks" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>{expanded?"Show fewer":`View all ${merged.length} checks`} <ChevronDown size={13}/></button>}
  </div>
}

export function ComparisonWorkspace({ taskSlug, baselineRun, challengerRun, baselineEvents, challengerEvents, running, legacyReplay }: {
  taskSlug: string;
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
  baselineEvents: LiveEventDoc[];
  challengerEvents: LiveEventDoc[];
  running: boolean;
  legacyReplay?: boolean;
}) {
  const [selected, setSelected] = useState<Pane | null>(null);
  const pane = selected ?? (!legacyReplay && isVisualTask(taskSlug) ? "workspace" : running || legacyReplay ? "activity" : "verification");
  const nav: Array<{id: Pane; label: string}> = [{id:"activity",label:"Activity"},{id:"verification",label:"Verification"},{id:"workspace",label:isVisualTask(taskSlug)?"Live preview":"Workspace"}];
  return <section className="cmp-workspace" aria-label="Inspect comparison">
    <nav className="cmp-workspace-nav" aria-label="Comparison view">
      {nav.map(({id,label})=><button type="button" key={id} aria-pressed={pane === id} onClick={()=>setSelected(id)}>{label}</button>)}
      {pane === "activity" && <small>{baselineEvents.length + challengerEvents.length} events</small>}
    </nav>
    {pane === "workspace" ? <SideBySideUiPreview taskSlug={taskSlug} baselineRun={baselineRun} challengerRun={challengerRun} baselineEvents={baselineEvents} challengerEvents={challengerEvents}/> : pane==="verification" ? <VerificationMatrix baseline={baselineRun} challenger={challengerRun}/> :
      <div className="cmp-workspace-columns">
        <RunLane role="baseline" run={baselineRun} events={baselineEvents} placeholderTitle="Harness 1" placeholderModules={[]} view="stream"/>
        <RunLane role="challenger" run={challengerRun} events={challengerEvents} placeholderTitle="Harness 2" placeholderModules={[]} view="stream"/>
      </div>}
  </section>;
}
