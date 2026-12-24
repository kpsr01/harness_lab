"use client";

import {
  ArrowRight, ArrowUpRight, Check, ChevronDown,
  GitFork, Play, Plus, Settings2, ShieldCheck, Terminal,
} from "lucide-react";
import { useState } from "react";
import type { ConfigDiffItem, HarnessConfig, ModuleId, PartnerReadiness, SandboxBackend } from "@/lib/types/harness";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import type { LiveRunDoc } from "@/components/RunLane";

export interface ArenaTask {
  slug: string;
  title: string;
  category: string;
  difficulty: string;
  description: string;
  snapshotHash: string;
  recommendedModules: ModuleId[];
}

export interface ArenaExperiment {
  _id: string;
  title: string;
  taskSlug: string;
  runMode: string;
  status: string;
  sandboxBackend: string;
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
  changedVariables?: ConfigDiffItem[];
}

const CHALLENGE_COPY: Record<string, { label: string; title: string; description: string }> = {
  "react-kanban-bugfix": {
    label: "01 / Visual debugging", title: "Fix a broken Kanban board",
    description: "Repair visual clipping, filter states, and state transitions. Compare the resulting apps in two live browser windows.",
  },
  "firecrawl-buildbreak-spec": {
    label: "02 / Documentation", title: "Implement an external specification",
    description: "Turn the live Build Break rules into working validation code. See how real documentation retrieval changes correctness.",
  },
  "react-kanban-memory-followup": {
    label: "03 / Project memory", title: "Remember the architecture",
    description: "Implement undo/redo using stored architecture decisions. Select a past private session in advanced setup, or use a labeled fixture.",
  },
};

export function moduleTitle(id: string) {
  return MODULE_LIST.find((module) => module.id === id)?.shortLabel ?? id;
}

function score(run: LiveRunDoc | null | undefined) {
  const evaluation = run?.evaluation;
  return run?.status === "completed" && hasCompleteGrade(evaluation)
    ? `${evaluation.passedChecks}/${evaluation.totalChecks}`
    : "—";
}

function LaneBlueprint({ harness, role, children }: { harness: HarnessConfig; role: "baseline" | "challenger"; children?: React.ReactNode }) {
  const model = PROVIDER_MODELS[harness.model.provider]?.find(m => m.id === harness.model.modelId)?.label ?? harness.model.modelId;
  return <article className={`demo-lane demo-${role}`}>
    <div className="demo-lane-heading"><div className="demo-lane-letter">{role === "baseline" ? "A" : "B"}</div><div><h2>{role === "baseline" ? "Baseline" : "Challenger"}</h2><p>{role === "baseline" ? "Control harness" : "Your modified harness"}</p></div><span className="demo-model">{model}</span></div>
    <div className="demo-core"><span className="demo-core-icon"><Terminal size={19}/></span><div><strong>Pi agent core</strong><div className="demo-tool-list">{["read","write","edit","bash"].map(tool => <code key={tool}>{tool}</code>)}</div></div></div>
    {role === "baseline" ? <div className="demo-vanilla">{harness.enabledModules.length ? harness.enabledModules.map(id => <span key={id} className="demo-module selected"><Check size={13}/> {moduleTitle(id)}</span>) : <><span className="demo-empty-dot"/><span>No additional capabilities</span></>}</div> : children}
  </article>;
}

export function ExperimentArena({
  tasks, selectedTaskSlug, baseline, challenger, partners, sandboxBackend, configDiff,
  recent, loading, launching, launchReady, authenticated, isolatedModule, publishDemo, onPublishDemo, onStudy, onChooseTask, onToggleModule,
  onIsolateModule, onLaunch, onConfigure, onModelKeys, onOpenExperiment, onPartners,
}: {
  tasks: ArenaTask[];
  selectedTaskSlug: string;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  partners: PartnerReadiness[];
  sandboxBackend: SandboxBackend;
  configDiff: ConfigDiffItem[];
  recent: ArenaExperiment[];
  loading: boolean;
  launching: boolean;
  launchReady: boolean;
  authenticated: boolean;
  isolatedModule: ModuleId | null;
  publishDemo: boolean;
  onPublishDemo: (publish: boolean) => void;
  onStudy: () => void;
  onChooseTask: (slug: string) => void;
  onToggleModule: (id: ModuleId) => void;
  onIsolateModule: (id: ModuleId) => void;
  onLaunch: () => void;
  onConfigure: () => void;
  onModelKeys: () => void;
  onOpenExperiment: (id: string) => void;
  onPartners: () => void;
}) {
  const activeTask = tasks.find((task) => task.slug === selectedTaskSlug);
  const completedLive = recent.filter((experiment) => experiment.runMode === "live" && experiment.status === "completed" && experiment.baselineRun?.status === "completed" && experiment.challengerRun?.status === "completed" && hasCompleteGrade(experiment.baselineRun.evaluation) && hasCompleteGrade(experiment.challengerRun.evaluation));
  // Feature an illustrative, explicitly labeled measured run. Prefer a
  // single module change with matching evaluators over a multi-variable result.
  // Other completed results, including regressions, remain available in History.
  const improved = (experiment: ArenaExperiment) => {
    const a = experiment.baselineRun?.evaluation, b = experiment.challengerRun?.evaluation;
    return hasCompleteGrade(a) && hasCompleteGrade(b) && a.totalChecks === b.totalChecks
      && a.evaluatorVersion === b.evaluatorVersion && b.passedChecks > a.passedChecks;
  };
  const singleModule = (experiment: ArenaExperiment) => experiment.changedVariables?.length === 1
    && experiment.changedVariables[0].category === "module";
  const latest = completedLive.find(experiment => experiment.taskSlug === "react-kanban-memory-followup" && singleModule(experiment) && improved(experiment))
    ?? completedLive.find(experiment => singleModule(experiment) && improved(experiment))
    ?? completedLive.find(experiment => experiment.taskSlug === "firecrawl-buildbreak-spec" && improved(experiment))
    ?? completedLive.find(experiment => experiment.taskSlug === selectedTaskSlug) ?? completedLive[0];
  const [allModules, setAllModules] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const ready = partners.filter((partner) => partner.configured).length;
  const recommended = activeTask?.recommendedModules ?? [];
  const available = MODULE_LIST.filter(m => !m.partnerId || partners.some(p => p.id === m.partnerId && p.configured));
  // Always show active modules, and otherwise a short set of relevant options.
  const primary = MODULE_LIST.filter(m => challenger.enabledModules.includes(m.id) || recommended.includes(m.id));
  const visible = allModules ? MODULE_LIST : primary.length ? primary : available.slice(0, 4);
  const taskTitle = (task: ArenaTask) => CHALLENGE_COPY[task.slug]?.title ?? task.title;
  const canLaunch = !!activeTask && authenticated && launchReady && !launching;
  return <main id="main-content" className="demo-arena">
    <div className="demo-wrap">
      <header className="demo-head">
        <div><h1>Build a better<br className="demo-title-break"/> coding agent<span className="demo-title-period">.</span></h1><p>Same task, two harnesses. Change the tools, watch them run, measure what actually improves.</p></div>
        {latest && <button className="demo-replay" onClick={() => onOpenExperiment(latest._id)}><span className="demo-replay-top"><span>{singleModule(latest) ? `Recorded: ${latest.changedVariables![0].field}` : "Recorded experiment"}</span><ArrowUpRight size={16}/></span><span className="demo-replay-metrics"><strong>{score(latest.baselineRun)}</strong><ArrowRight size={20}/><strong>{score(latest.challengerRun)}</strong><span>checks<br/>passed</span></span><span className="demo-replay-bottom"><Play size={13} fill="currentColor"/> Watch the real run</span></button>}
      </header>
      <section className="demo-workbench" aria-label="Build a comparison">
        <div className="demo-task">
          <div className="demo-task-field"><label htmlFor="demo-task"><span className="demo-index">01</span> Pick a task</label><select id="demo-task" value={selectedTaskSlug} onChange={e => onChooseTask(e.target.value)} disabled={loading || launching}>
            {loading && <option value={selectedTaskSlug}>Loading challenges…</option>}
            {!loading && tasks.length===0 && <option value={selectedTaskSlug}>No challenges available</option>}
            {tasks.map(t => <option key={t.slug} value={t.slug}>{taskTitle(t)}</option>)}
            <option value="custom">Custom task…</option>
          </select><p>{activeTask ? CHALLENGE_COPY[activeTask.slug]?.description ?? activeTask.description : loading ? "Loading experiment definitions." : "Choose a seeded task or configure your own."}</p></div>
          <div className="demo-task-meta"><span><GitFork size={14}/> Same starting files</span><span><ShieldCheck size={14}/> Independent checks</span><button onClick={onModelKeys} className="demo-link"><Settings2 size={14}/> Models &amp; API keys</button></div>
        </div>
        <div className="demo-split" aria-hidden="true"><span/><span className="demo-split-label"><GitFork size={13}/> Identical starting snapshot</span><span/></div>
        <div className="demo-lanes">
          <LaneBlueprint harness={baseline} role="baseline" />
          <LaneBlueprint harness={challenger} role="challenger">
            <div className="demo-modules"><div className="demo-module-label"><span>Add modules <b>{challenger.enabledModules.length} active</b></span><button className="demo-link" onClick={() => setAllModules(v=>!v)} aria-expanded={allModules}>{allModules ? "Show less" : "All modules"} <ChevronDown size={13}/></button></div><div className="demo-chips">{visible.map(m => {
              const selected = challenger.enabledModules.includes(m.id);
              const configured = available.some(a=>a.id===m.id);
              return <button type="button" key={m.id} title={configured ? m.effectSummary : "Provider not configured"} aria-pressed={selected} className={`demo-module ${selected ? "selected" : ""}`} disabled={!configured && !selected} onClick={() => onToggleModule(m.id)}>{selected ? <Check size={13}/> : <Plus size={13}/>} {m.shortLabel}</button>;
            })}</div></div>
          </LaneBlueprint>
        </div>
        <div className="demo-run">
          <div><strong>{configDiff.length===0 ? "Identical control" : configDiff.length===1 ? "One configuration change" : `${configDiff.length} configuration changes`}</strong><p>{sandboxBackend} sandboxes · <button className="demo-link" onClick={()=>setOptionsOpen(v=>!v)} aria-expanded={optionsOpen}>Experiment options <ChevronDown size={13}/></button></p></div>
          <button className="demo-run-button" disabled={!canLaunch} onClick={onLaunch}><Play size={18} fill="currentColor"/>{launching ? "Starting comparison…" : !authenticated ? "Preparing session…" : !launchReady ? "Providers unavailable" : "Run comparison"}<ArrowRight size={18}/></button>
        </div>
        {optionsOpen && <div className="demo-options">
          <button className="demo-link" onClick={onConfigure}><Settings2 size={14}/> Advanced setup: task, models, harness configuration</button>
          <label><input type="checkbox" checked={publishDemo} onChange={e=>onPublishDemo(e.target.checked)}/> Publish this seeded comparison</label>
          <span>Estimated model budget: ${(baseline.budgets.maxCostUsd+challenger.budgets.maxCostUsd).toFixed(2)} per pair, plus sandbox and partner usage.</span>
          <div className="demo-isolate"><label htmlFor="isolate-module">Isolate one module</label><select id="isolate-module" value={isolatedModule??""} onChange={e=>{if(e.target.value)onIsolateModule(e.target.value as ModuleId);}}><option value="">Choose module</option>{available.map(m=><option key={m.id} value={m.id}>{m.shortLabel}</option>)}</select>{isolatedModule&&<button className="demo-link" disabled={!canLaunch} onClick={onStudy}>Run 3-pair study <ArrowRight size={14}/></button>}</div>
        </div>}
      </section>
      <footer className="demo-footer"><span>Built with Convex, Pi and Daytona.</span><div><button className="demo-link" onClick={onConfigure}>Advanced setup</button><button className="demo-link" onClick={onPartners}>Integrations ({ready}/{partners.length||"—"}) <ArrowUpRight size={13}/></button></div></footer>
    </div>
  </main>;

}

export function ExperimentScorecard({ baseline, challenger, running, replay, legacyReplay }: {
  baseline: LiveRunDoc | null; challenger: LiveRunDoc | null;
  running: boolean; replay: boolean; legacyReplay?: boolean;
}) {
  if (legacyReplay) return <section className="research-scorecard"><span className="research-label">Legacy scripted replay</span><h2>Illustrative record, not measured evidence</h2><p>Open a published live experiment to inspect actual recorded outcomes. Scripted replay results are excluded from studies.</p></section>;
  const lanes = [{ name: "Baseline", ab: "A", run: baseline }, { name: "Challenger", ab: "B", run: challenger }] as const;
  const bothComplete = baseline?.status === "completed" && challenger?.status === "completed";
  const baselineEval = baseline?.evaluation;
  const challengerEval = challenger?.evaluation;
  const scoreDelta = hasCompleteGrade(baselineEval) && hasCompleteGrade(challengerEval) && baselineEval.evaluatorVersion === challengerEval.evaluatorVersion && baselineEval.totalChecks === challengerEval.totalChecks ? challengerEval.score - baselineEval.score : null;
  const equalScores = scoreDelta === 0;
  const outcome = !bothComplete ? running ? "Experiment in progress" : "Awaiting complete results" : scoreDelta === null ? "No comparable evaluation" : equalScores ? "Equal verified correctness" : scoreDelta > 0 ? `Challenger passed ${challengerEval!.passedChecks - baselineEval!.passedChecks} more checks` : `Baseline passed ${baselineEval!.passedChecks - challengerEval!.passedChecks} more checks`;
  return (
    <section className="research-scorecard" aria-label="Experiment results">
      <div className="research-scorehead"><div><span className="research-label">{replay ? "Recorded replay" : running ? "Live observation" : "Experiment record"}</span><h2>{outcome}</h2></div><span className={`research-score-status ${running ? "running" : ""}`}>{running && <span className="research-dot" />}{running ? "Streaming evidence" : "Single-run observation"}</span></div>
      <div className="result-lanes" aria-label="Measured comparison">
        {lanes.map((lane) => {
          const evaluation = lane.run?.evaluation;
          const valid = lane.run?.status === "completed" && hasCompleteGrade(evaluation);
          const fraction = valid ? Math.min(1,Math.max(0,evaluation!.passedChecks / evaluation!.totalChecks)) : 0;
          return <article key={lane.ab} className={`result-lane result-lane-${lane.ab.toLowerCase()}`}>
            <header><span className="result-letter">{lane.ab}</span><strong>{lane.name}</strong><small>{lane.run?.status ?? "waiting"}</small></header>
            <div className="result-primary"><strong>{score(lane.run)}</strong><span>checks passed</span></div>
            <div className="result-track" aria-hidden="true"><i style={{transform:`scaleX(${fraction})`}}/></div>
            <div className="result-metrics"><div><small>Elapsed time</small><strong>{lane.run?.metrics.elapsedMs != null ? `${(lane.run.metrics.elapsedMs / 1000).toFixed(1)}s` : "—"}</strong></div><div><small>Model cost (est.)</small><strong>{lane.run?.metrics.estimatedCostUsd == null ? "—" : `$${lane.run.metrics.estimatedCostUsd.toFixed(4)}`}</strong></div></div>
          </article>;
        })}
      </div>

    </section>
  );
}
