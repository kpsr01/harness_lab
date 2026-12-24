"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownRight, ArrowRight, Check, Circle, CircleAlert, Copy, FlaskConical, GitBranch, GitCommitHorizontal, LockKeyhole, Microscope, Plus, ShieldCheck, Square, X } from "lucide-react";
import { createBaselineHarness, MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import type { HarnessConfig, ModelProvider, PartnerReadiness } from "@/lib/types/harness";
import type { ArenaTask, ArenaExperiment } from "./ExperimentArena";
import "./evolution-lab.css";

type Objective = "correctness" | "cost" | "latency";
type Metric = { score?: number | null; passedChecks?: number | null; totalChecks?: number | null; elapsedMs?: number | null; estimatedCostUsd?: number | null; costUsd?: number | null; metrics?: { elapsedMs?: number | null; estimatedCostUsd?: number | null }; evaluation?: { score: number; passedChecks: number; totalChecks: number } };
type Trial = { kind: "training" | "holdout"; module?: string; status: string; experimentId?: string; readToken?: string; proposalReason?: string; incumbentFingerprint?: string; candidateFingerprint?: string; taskFingerprint?: string; decision?: string; baseline?: Metric; variant?: Metric; reason?: string };
type Study = { _id: string; status: string; trainingTaskSlug: string; holdoutTaskSlug: string; baseline: HarnessConfig; champion?: HarnessConfig; modules: string[]; rounds: number; budgetUsd: number; reservedUsd: number; objective: Objective; trials: Trial[]; createdAt: number; updatedAt: number; error?: string; publishedAt?:number };
type ProviderReadiness = Record<ModelProvider, { configured: boolean }>;

const money = (n?: number | null) => n == null || !Number.isFinite(n) ? "—" : `$${n.toFixed(3)}`;
const seconds = (n?: number | null) => n == null || !Number.isFinite(n) ? "—" : `${(n / 1000).toFixed(1)}s`;
const cost = (m?: Metric) => m?.estimatedCostUsd ?? m?.costUsd ?? m?.metrics?.estimatedCostUsd;
const latency = (m?: Metric) => m?.elapsedMs ?? m?.metrics?.elapsedMs;
const checks = (m?: Metric) => m?.evaluation?.passedChecks ?? m?.passedChecks;
const total = (m?: Metric) => m?.evaluation?.totalChecks ?? m?.totalChecks;
const score = (m?: Metric) => {
  const n = checks(m), d = total(m);
  return n != null && d != null && d > 0 ? n / d : undefined;
};
const title = (id?: string) => MODULE_LIST.find((m) => m.id === id)?.name ?? id ?? "Holdout";
const complete = (status: string) => ["completed", "failed", "cancelled", "canceled", "stopped", "budget_exhausted"].includes(status);
const accepted = (trial: Trial) => ["accepted", "accept", "promote", "promoted"].includes(trial.decision ?? "");
const rejected = (trial: Trial) => ["rejected", "reject", "retain", "retained"].includes(trial.decision ?? "");
const label = (value: string) => value.replaceAll("_", " ");

function Measurement({ metric }: { metric?: Metric }) {
  return <div className="evo-measure"><strong>{checks(metric) != null && total(metric) != null ? `${checks(metric)}/${total(metric)}` : "—"}</strong><span>{seconds(latency(metric))}</span><span>{money(cost(metric))}</span></div>;
}

function Frontier({ trials }: { trials: Trial[] }) {
  const [axis, setAxis] = useState<"cost" | "latency">("cost");
  const values = trials.filter((t) => t.kind === "training" && t.status === "completed").flatMap((t, i) => ([{m:t.baseline, label:`T${i+1} control`, variant:false},{m:t.variant,label:`T${i+1} variant`,variant:true}]));
  const points = values.flatMap((p) => {
    const y = score(p.m); const x = axis === "cost" ? cost(p.m) : latency(p.m);
    return x != null && y != null && Number.isFinite(x) && x >= 0 ? [{...p,x,y}] : [];
  });
  const max = Math.max(...points.map((p) => p.x), axis === "cost" ? .001 : 1000) * 1.15;
  const xs = (x: number) => 54 + (x / max) * 394;
  const ys = (y: number) => 180 - y * 144;
  const pareto = points.filter((p) => !points.some((q) => q.x <= p.x && q.y >= p.y && (q.x < p.x || q.y > p.y))).sort((a,b)=>a.x-b.x);
  return <section className="evo-card evo-frontier">
    <header className="evo-section-head"><div><span className="evo-kicker">Measured trade-offs</span><h2>Pareto frontier</h2></div><div className="evo-segment"><button aria-pressed={axis==="cost"} onClick={()=>setAxis("cost")}>Cost</button><button aria-pressed={axis==="latency"} onClick={()=>setAxis("latency")}>Time</button></div></header>
    {points.length ? <>
    <svg className="evo-plot" viewBox="0 0 480 228" role="img" aria-label={`Training observations: correctness against ${axis}. Higher and left is better.`}>
      {[0,.25,.5,.75,1].map(y=><g key={y}><line x1="54" x2="448" y1={ys(y)} y2={ys(y)} stroke="#d5d9ce" strokeDasharray="3 4"/><text x="44" y={ys(y)+4} textAnchor="end">{Math.round(y*100)}%</text></g>)}
      {[0,.5,1].map(x=><text key={x} x={xs(x*max)} y="199" textAnchor="middle">{axis==="cost"?money(x*max):seconds(x*max)}</text>)}
      <path d="M54 36V180H448" fill="none" stroke="#82948a"/>
      {pareto.length > 1 && <polyline points={pareto.map(p=>`${xs(p.x)},${ys(p.y)}`).join(" ")} fill="none" stroke="#347550" strokeDasharray="5 4" strokeWidth="2"/>}
      {points.map((p,i)=><circle key={i} cx={xs(p.x)} cy={ys(p.y)} r={6} fill={p.variant?"#b73d24":"#244cad"} stroke="#fff" strokeWidth="1.5"><title>{p.label}: {(p.y*100).toFixed(0)}%, {axis==="cost"?money(p.x):seconds(p.x)}</title></circle>)}
      <text x="251" y="221" textAnchor="middle">{axis==="cost"?"Estimated model cost":"Elapsed time"} · lower is better</text>
    </svg><div className="evo-legend"><span><i className="control"/>Control</span><span><i className="variant"/>Variant</span><span><i className="frontier"/>Nondominated</span></div>
    </> : <div className="evo-chart-empty"><Activity size={30}/><strong>No measured points yet</strong><span>Only independently graded training runs with measured {axis} appear here.</span></div>}
    <p className="evo-footnote">Observed training runs only, not a statistical estimate. Holdout runs stay separate.</p>
  </section>;
}

function Lineage({ study, onOpenExperiment }: { study: Study; onOpenExperiment: (id:string,readToken?:string)=>void }) {
  const trials = study.trials ?? [];
  const training = trials.filter(t=>t.kind==="training");
  const holdout = trials.find(t=>t.kind==="holdout");
  let incumbent = "V0";
  return <section className="evo-card evo-lineage">
    <header className="evo-section-head"><div><span className="evo-kicker">One mutation at a time</span><h2>Harness lineage</h2></div><GitBranch size={22}/></header>
    <div className="evo-lineage-root"><span className="evo-node-icon"><FlaskConical size={19}/></span><div><strong>V0 · Vanilla harness</strong><small>{study.baseline.model.modelId} · Pi core</small></div><span className="evo-badge">ROOT</span></div>
    {training.map((trial,i)=>{
      const parent = incumbent;
      const version = `V${i+1}`;
      if (accepted(trial)) incumbent = version;
      return <article key={i} className={`evo-generation ${accepted(trial)?"is-accepted":rejected(trial)?"is-rejected":"is-pending"}`}>
        <div className="evo-generation-line"><GitCommitHorizontal size={18}/><span>{parent} → {version}</span><span className="evo-generation-status">{accepted(trial)?<Check size={14}/>:rejected(trial)?<X size={14}/>:<Circle size={11}/>} {label(trial.decision ?? trial.status)}</span></div>
        <h3>+ {title(trial.module)}</h3>
        {trial.proposalReason && <div className="evo-proposal"><span className="evo-kicker">Why this mutation?</span><p>{trial.proposalReason}</p></div>}
        <div className="evo-metric-caption">Independent checks · elapsed · estimated model cost</div><div className="evo-metric-table"><div><span>Control</span><Measurement metric={trial.baseline}/></div><div><span>Variant</span><Measurement metric={trial.variant}/></div></div>
        {trial.reason && <p><strong>Decision:</strong> {trial.reason}</p>}
        {trial.incumbentFingerprint&&trial.candidateFingerprint&&<small className="evo-footnote">Config fingerprints {trial.incumbentFingerprint.slice(0,8)} → {trial.candidateFingerprint.slice(0,8)}</small>}
        {trial.experimentId && <button type="button" className="evo-inline" onClick={()=>onOpenExperiment(trial.experimentId!,trial.readToken)}>Inspect pair <ArrowRight size={13}/></button>}
      </article>;
    })}
    {!training.length && <p className="evo-footnote">Waiting for the first paired experiment. No outcome is assumed.</p>}
    <div className="evo-lineage-root evo-champion"><span className="evo-node-icon"><ShieldCheck size={19}/></span><div><strong>{incumbent} · Current champion</strong><small>{(study.champion?.enabledModules ?? study.baseline.enabledModules).map(title).join(" + ") || "No optional modules"}</small></div><span className="evo-badge">CONTROL</span></div>
    <div className="evo-holdout"><span className="evo-kicker"><LockKeyhole size={13}/> Sealed holdout</span><h3>{holdout ? label(holdout.decision ?? holdout.status) : "Reserved for final validation"}</h3><p>Original root vs final champion, on a different task. Not used to select mutations.</p>{holdout && <><div className="evo-metric-table"><div><span>Original</span><Measurement metric={holdout.baseline}/></div><div><span>Champion</span><Measurement metric={holdout.variant}/></div></div>{holdout.reason && <p>{holdout.reason}</p>}{holdout.experimentId && <button className="evo-inline" onClick={()=>onOpenExperiment(holdout.experimentId!,holdout.readToken)}>Inspect holdout <ArrowRight size={13}/></button>}</>}</div>
  </section>;
}

export function EvolutionLab({ tasks, partners, providers, authenticated, workerConfigured, onHome, onOpenExperiment, initialStudyId, recordedEvidence, onStudyNavigate }: { tasks: ArenaTask[]; partners: PartnerReadiness[]; providers: ProviderReadiness; authenticated: boolean; workerConfigured: boolean; onHome:()=>void; onOpenExperiment:(id:string,readToken?:string)=>void; initialStudyId?:string; recordedEvidence?:ArenaExperiment; onStudyNavigate?:(id:string)=>void }) {
  const [training, setTraining] = useState("billing-idempotency-regression");
  const [holdout, setHoldout] = useState("queue-recovery-holdout");
  const [provider,setProvider] = useState<ModelProvider>("anthropic");
  const [model,setModel] = useState("");
  const [modules,setModules] = useState<string[]>(["code_search","verification_loop"]);
  const [rounds,setRounds] = useState(2);
  const [budget,setBudget] = useState(1);
  const [objective,setObjective] = useState<Objective>("correctness");
  const [studyId,setStudyId] = useState(initialStudyId ?? "");
  const [study,setStudy] = useState<Study|null>(null);
  const [ownedStudy,setOwnedStudy] = useState(false);
  const [history,setHistory] = useState<Study[]>([]);
  const [publicStudies,setPublicStudies] = useState<Study[]>([]);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [copied,setCopied] = useState(false);
  const [authorize,setAuthorize] = useState(false);
  const eligibleTasks = tasks.filter(t=>["react-kanban-bugfix","billing-idempotency-regression","config-resolution-navigation","queue-recovery-holdout"].includes(t.slug));
  const trainingTasks = eligibleTasks.filter(t=>t.slug!=="queue-recovery-holdout");
  const readyModules = useMemo(()=>MODULE_LIST.filter(m=>m.id!=="supermemory" && (!m.partnerId || partners.some(p=>p.id===m.partnerId && p.configured))),[partners]);
  const serverProviders = (["anthropic","openai","google"] as ModelProvider[]).filter(p=>providers[p]?.configured);
  const selectedProvider = serverProviders.includes(provider)?provider:serverProviders[0]??provider;
  const modelOptions = PROVIDER_MODELS[selectedProvider] ?? [];
  const selectedModel = modelOptions.some(m=>m.id===model)?model:modelOptions[0]?.id;
  const chosen = modules.filter(id=>readyModules.some(m=>m.id===id));
  const perRunCap = Math.min(1.5,Math.floor((budget/(2*(rounds+1)))*100)/100);
  const active = study && !complete(study.status);

  useEffect(()=>setAuthorize(false),[budget,rounds,training,holdout,objective,provider,model,modules]);

  useEffect(()=>{
    let live=true;
    fetch("/api/evolution/public",{cache:"no-store"}).then(async r=>{if(!r.ok)return;const data=await r.json();if(live)setPublicStudies(data.studies??[]);}).catch(()=>{});
    return()=>{live=false;};
  },[study?.publishedAt]);

  useEffect(()=>{
    if(!authenticated){setStudy(null);setHistory([]);return;}
    let live=true;
    fetch("/api/evolution",{cache:"no-store"}).then(async r=>{if(!r.ok)return;const data=await r.json();if(live)setHistory(Array.isArray(data)?data:data.studies??[]);}).catch(()=>{});
    return ()=>{live=false;};
  },[authenticated,studyId,study?.status]);

  useEffect(()=>{
    if(!studyId) return;
    let live=true; let timer:ReturnType<typeof setTimeout>;
    const poll=async()=>{
      try {
        let privateRead = authenticated;
        let res=await fetch(`/api/evolution/${encodeURIComponent(studyId)}${privateRead?"":"/public"}`,{cache:"no-store"});
        if(!res.ok && privateRead) { privateRead=false;res=await fetch(`/api/evolution/${encodeURIComponent(studyId)}/public`,{cache:"no-store"}); }
        const data=await res.json();
        if(!res.ok)throw new Error("This study is private or unavailable. Open it from the browser that created it, or use a published summary link.");
        if(live){setOwnedStudy(privateRead);setStudy(data.study??data);setError(""); if(!complete((data.study??data).status))timer=setTimeout(poll,2200);}
      }catch(err){if(live)setError(err instanceof Error?err.message:"Could not read study.");}
    };
    void poll();
    return()=>{live=false;clearTimeout(timer);};
  },[authenticated,studyId]);

  const navigate=(id:string)=>{
    setStudy(null);setOwnedStudy(false);setError("");setStudyId(id);onStudyNavigate?.(id);
    window.history.replaceState(null,"",id?`?evolution=${encodeURIComponent(id)}`:"?evolution");
  };
  const launch=async()=>{
    if(!authenticated){setError("Guest session not ready. Refresh the page and try again.");return;}
    setBusy(true);setError("");
    try {
      const baseline=createBaselineHarness();
      baseline.model={...baseline.model,provider:selectedProvider,modelId:selectedModel!};
      baseline.budgets.maxCostUsd=perRunCap;
      const res=await fetch("/api/evolution",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({baseline,trainingTaskSlug:training,holdoutTaskSlug:holdout,modules:chosen,rounds,budgetUsd:budget,objective,authorize})});
      const data=await res.json();if(!res.ok)throw new Error(data.error??"Could not create study.");
      const id=data.studyId??data.study?._id??data._id;
      if(typeof id!=="string")throw new Error("Study created but response did not include an ID.");
      navigate(id);setAuthorize(false);if(data.study){setOwnedStudy(true);setStudy(data.study);}
    }catch(err){setError(err instanceof Error?err.message:"Could not start study.");}finally{setBusy(false);}
  };
  const cancel=async()=>{
    setBusy(true);setError("");
    try {const res=await fetch(`/api/evolution/${encodeURIComponent(studyId)}/cancel`,{method:"POST"});const data=await res.json();if(!res.ok)throw new Error(data.error??"Could not stop study.");if(data.study)setStudy(data.study);}
    catch(err){setError(err instanceof Error?err.message:"Could not stop study.");}finally{setBusy(false);}
  };
  const publish=async()=>{
    if(!window.confirm("Publish the completed study summary, including model, module names, benchmark names and measured metrics? Private run links and prompts are excluded."))return;
    setBusy(true);setError("");
    try{const res=await fetch(`/api/evolution/${encodeURIComponent(studyId)}/publish`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({authorize:true})});const data=await res.json();if(!res.ok)throw new Error(data.error??"Could not publish study.");setStudy(data.study);}
    catch(err){setError(err instanceof Error?err.message:"Could not publish study.");}finally{setBusy(false);}
  };
  const copy=async()=>{try{await navigator.clipboard.writeText(window.location.href);setCopied(true);setTimeout(()=>setCopied(false),1600);}catch{setError("Copy the study link from your address bar.");}};
  const canLaunch=workerConfigured && partners.some(p=>p.id==="daytona" && p.configured) && Boolean(selectedModel) && !!serverProviders.length && training!==holdout && trainingTasks.some(t=>t.slug===training) && eligibleTasks.some(t=>t.slug===holdout) && chosen.length<=5 && rounds<=chosen.length && rounds>0 && rounds<=5 && Number.isInteger(rounds) && budget>=.04*(rounds+1) && budget<=15;
  return <main className="evo-shell">
    <div className="evo-wrap">
      <button className="evo-inline" onClick={onHome}>← Experiment arena</button>
      <header className="evo-hero"><div><span className="evo-kicker"><Microscope size={16}/> HARNESS LAB / EXPERIMENT 02</span><h1>Evolve the harness.<br/><em>Not the model.</em></h1><p>Grow a coding agent through controlled mutations. Measure each new capability against the incumbent, preserve the winner, and test the final design on a different task.</p></div><aside className="evo-method"><span className="evo-kicker">The scientific method</span><ol><li><span>01</span> Same starting snapshot & model</li><li><span>02</span> One module mutation per round</li><li><span>03</span> Independent grading, bounded spend</li><li><span>04</span> Final held-out comparison</li></ol></aside></header>
      {!authenticated && !study && <div className="evo-notice"><Activity size={20}/><div><strong>Preparing your guest session</strong><p>No sign-in or access token is needed. Design your study while the session initializes.</p></div></div>}
      {error && <div role="alert" className="evo-error"><CircleAlert size={18}/>{error}</div>}
      {!study && <section className="evo-guest">
        <header><div><span className="evo-kicker">How this lab works · no model calls</span><h2>What evolves, exactly?</h2></div><ShieldCheck size={24}/></header>
        <div className="evo-guest-steps">
          <article><span>01</span><GitBranch size={23}/><h3>Fork the incumbent</h3><p>Begin with Pi core. Add one approved module according to measured bottlenecks; keep the model and starting files fixed.</p></article>
          <article><span>02</span><Activity size={23}/><h3>Run both harnesses</h3><p>Daytona isolates each run, Convex persists the evidence, and the grader checks the actual resulting code.</p></article>
          <article><span>03</span><ShieldCheck size={23}/><h3>Retain or reject</h3><p>Never trade away an already passing check. Reserve a separate final task for the champion vs original root.</p></article>
        </div>
        <footer>{recordedEvidence ? <><div><strong>See the actual comparison engine</strong><p>{recordedEvidence.title} · recorded live A/B evidence, not an Evolution study.</p></div><button className="research-primary" onClick={()=>onOpenExperiment(recordedEvidence._id)}>Inspect recorded pair <ArrowRight size={14}/></button></>:<p className="evo-footnote">The walkthrough describes the implemented protocol, not a measured study. No sample scores are generated.</p>}</footer>
      </section>}

      {!study && publicStudies.length>0 && <section className="evo-card evo-history"><header className="evo-section-head"><div><span className="evo-kicker">Actual measured evidence</span><h2>Published Evolution studies</h2></div></header>{publicStudies.map(s=><button key={s._id} className="evo-history-row" onClick={()=>navigate(s._id)}><span><strong>{eligibleTasks.find(t=>t.slug===s.trainingTaskSlug)?.title??s.trainingTaskSlug}</strong><small>{s.rounds} mutations planned · {s.objective} · {new Date(s.createdAt).toLocaleDateString()}</small></span><span className="evo-badge">Published</span><ArrowRight size={16}/></button>)}</section>}
      {study ? <>
        <section className="evo-costbar"><div><span className="evo-kicker"><Activity size={14}/> Study {study._id.slice(-7)}</span><h2>{label(study.status)}</h2></div><div><small>Reserved budget</small><strong>{money(study.reservedUsd)} / {money(study.budgetUsd)}</strong><progress value={study.reservedUsd} max={study.budgetUsd}/></div><div><small>Objective</small><strong>{label(study.objective)}</strong><small>Independent paired comparisons</small></div><div className="evo-actions">{active && ownedStudy && <button className="evo-secondary" disabled={busy} onClick={cancel}><Square size={13}/> Stop</button>}{ownedStudy && study.status==="completed" && !study.publishedAt && <button className="evo-secondary" disabled={busy} onClick={publish}>Publish summary</button>}<button className="evo-secondary" onClick={copy}><Copy size={13}/> {copied?"Copied":"Copy study link"}</button><button className="evo-secondary" onClick={()=>navigate("")}><Plus size={13}/> New study</button></div></section>
        <p className="evo-footnote">Training: {eligibleTasks.find(t=>t.slug===study.trainingTaskSlug)?.title??study.trainingTaskSlug} · Holdout: {eligibleTasks.find(t=>t.slug===study.holdoutTaskSlug)?.title??study.holdoutTaskSlug}. {study.publishedAt ? "Published summary; private run artifacts are not shared." : "Private study is available in the browser that created it. Publish the summary to share publicly."}</p>
        {study.error&&<p className="evo-error" role="alert">{study.error}</p>}
        <div className="evo-results"><Lineage study={study} onOpenExperiment={onOpenExperiment}/><Frontier trials={study.trials??[]}/></div>
      </>: <div className="evo-config-grid">
        <section className="evo-card">
          <header className="evo-section-head"><div><span className="evo-kicker">01 / Controlled variables</span><h2>Study design</h2></div><FlaskConical size={22}/></header>
          <div className="evo-form">
            <label>Training task<select value={training} onChange={e=>setTraining(e.target.value)}>{trainingTasks.map(t=><option key={t.slug} value={t.slug}>{t.title}</option>)}</select><small>Each mutation is evaluated on the same snapshot; observations guide the next approved module.</small></label>
            <label>Holdout task<select value={holdout} onChange={e=>setHoldout(e.target.value)}>{eligibleTasks.map(t=><option key={t.slug} value={t.slug} disabled={t.slug===training}>{t.title}</option>)}</select><small>Never influences the selection process.</small></label>
            <label>Server model provider<select value={selectedProvider} onChange={e=>{setProvider(e.target.value as ModelProvider);setModel("");}}>{(serverProviders.length?serverProviders:["anthropic"]).map(p=><option key={p} value={p}>{p}</option>)}</select></label>
            <label>Fixed model<select value={selectedModel??""} onChange={e=>setModel(e.target.value)}>{modelOptions.map(m=><option key={m.id} value={m.id}>{m.label}</option>)}</select><small>Evolution uses server-configured keys, not personal BYOK.</small></label>
            <fieldset className="evo-objective"><legend>Selection objective</legend>{(["correctness","cost","latency"] as Objective[]).map(o=><label key={o} className={objective===o?"selected":""}><input type="radio" name="objective" value={o} checked={objective===o} onChange={()=>setObjective(o)}/><strong>{o}</strong></label>)}</fieldset>
          </div>
        </section>
        <section className="evo-card">
          <header className="evo-section-head"><div><span className="evo-kicker">02 / Mutation library</span><h2>Choose the search space</h2></div><GitBranch size={22}/></header>
          <div className="evo-module-list">{MODULE_LIST.filter(m=>m.id!=="supermemory").map(m=>{const ready=readyModules.some(r=>r.id===m.id);return <label key={m.id} className={`evo-module ${chosen.includes(m.id)?"selected":""}`}><input type="checkbox" checked={chosen.includes(m.id)} disabled={!ready||(!chosen.includes(m.id)&&chosen.length>=5)} onChange={e=>setModules(v=>e.target.checked?[...v,m.id]:v.filter(id=>id!==m.id))}/><div><strong>{m.name}</strong><small>{m.effectSummary}</small></div>{!ready&&<span className="evo-badge">Not configured</span>}</label>})}</div>
        </section>
        <section className="evo-card evo-budget">
          <header className="evo-section-head"><div><span className="evo-kicker">03 / Budget guardrail</span><h2>Run only what you authorize</h2></div><ShieldCheck size={22}/></header>
          <div className="evo-form evo-budget-form"><label>Maximum mutation rounds<input type="number" min="1" max={Math.min(5,chosen.length)} step="1" value={rounds} onChange={e=>setRounds(Number(e.target.value))}/></label><label>Study model cost cap (USD)<input type="number" min=".2" max="15" step=".1" value={budget} onChange={e=>setBudget(Number(e.target.value))}/></label></div>
          <div className="evo-plan"><div><small>Planned sandbox runs (up to)</small><strong>{2*(rounds+1)}</strong></div><div><small>Per-run model allowance</small><strong>{money(perRunCap)}</strong></div><div><small>Final independent challenge</small><strong>1 pair</strong></div></div>
          <p className="evo-footnote">The reserved model-cost cap is not a sandbox/provider invoice. Latency and cost objectives must preserve every passing check and improve the selected metric by at least 10% at equal correctness.</p>
          {authenticated&&<label className="evo-authorization"><input type="checkbox" checked={authorize} onChange={e=>setAuthorize(e.target.checked)}/> I authorize up to {money(budget)} in estimated model spend plus sandbox and partner charges.</label>}
          <button className="research-primary evo-launch" disabled={busy||!authenticated||!canLaunch||!authorize} onClick={launch}>{busy?"Starting…":authenticated?<><FlaskConical size={16}/> Launch evolution study <ArrowRight size={16}/></>:<><Activity size={16}/> Preparing guest session…</>}</button>
          {authenticated&&!canLaunch&&<p className="evo-footnote">Choose two distinct seeded tasks, a configured worker and server model, and enough ready modules for the selected rounds.</p>}
        </section>
      </div>}
      {studyId&&!study&&!error&&<p role="status">Loading study…</p>}
      {authenticated&&history.length>0&&<section className="evo-card evo-history"><header className="evo-section-head"><div><span className="evo-kicker">Persisted studies</span><h2>Evolution history</h2></div></header>{history.map(s=><button key={s._id} className="evo-history-row" onClick={()=>navigate(s._id)}><span><strong>{eligibleTasks.find(t=>t.slug===s.trainingTaskSlug)?.title??s.trainingTaskSlug}</strong><small>{new Date(s.createdAt).toLocaleString()} · {s.objective}</small></span><span className="evo-badge">{label(s.status)}</span><ArrowDownRight size={16}/></button>)}</section>}
    </div>
  </main>;
}
