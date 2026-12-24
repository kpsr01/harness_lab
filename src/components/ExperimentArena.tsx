"use client";

import {
  ArrowRight, ArrowUpRight, BookOpen, BrainCircuit, Check, Code2, FlaskConical,
  GitFork, Globe, Layers3, Play, Plus, Scan, Settings2, ShieldCheck,
  Terminal,
} from "lucide-react";
import type { ConfigDiffItem, HarnessConfig, ModuleId, PartnerReadiness, SandboxBackend } from "@/lib/types/harness";
import { hasCompleteGrade } from "@/lib/grader/validity";
import { MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import type { LiveEventDoc, LiveRunDoc } from "@/components/RunLane";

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

function MetricValue({ value }: { value: string }) {
  return <span className="research-number">{value}</span>;
}

function LaneBlueprint({ harness, role }: { harness: HarnessConfig; role: "baseline" | "challenger" }) {
  return (
    <article className={`research-blueprint research-${role}`}>
      <div className="research-lane-top">
        <div><div className="research-lane-index">{role === "baseline" ? "A" : "B"}</div>
          <div><h3>{role === "baseline" ? "Baseline" : "Challenger"}</h3><p>{role === "baseline" ? "Control harness" : "Modified harness"}</p></div>
        </div>
        <span className="research-chip"><span className="research-dot" /> Defined</span>
      </div>
      <div className="research-model">
        <span className="research-model-icon"><Terminal size={17} /></span>
        <div><small>Pi core / {harness.model.thinkingLevel ?? "off"} reasoning</small><strong>{PROVIDER_MODELS[harness.model.provider]?.find((model) => model.id === harness.model.modelId)?.label ?? harness.model.modelId}</strong></div>
      </div>
      <div className="research-connector" aria-hidden="true"><span /></div>
      <div className="research-core-tools" aria-label="Core tools">
        {["read", "write", "edit", "bash"].map((tool) => <span key={tool}><Code2 size={12} />{tool}</span>)}
      </div>
      <div className="research-connector" aria-hidden="true"><span /></div>
      <div className="research-module-stack">
        {harness.enabledModules.length ? harness.enabledModules.map((id) => <span key={id}><Plus size={12} />{moduleTitle(id)}</span>) : <p>No optional layers. A clean control.</p>}
      </div>
      <div className="research-blueprint-foot"><span><Layers3 size={13} /> {4} core tools + {harness.enabledModules.length} modules</span><span>{harness.toolExecutionMode}</span></div>
    </article>
  );
}

export function ExperimentArena({
  tasks, selectedTaskSlug, baseline, challenger, partners, sandboxBackend, configDiff,
  recent, loading, launching, launchReady, authenticated, isolatedModule, publishDemo, onPublishDemo, onStudy, onChooseTask, onToggleModule,
  onIsolateModule, onLaunch, onConfigure, onModelKeys, onOpenExperiment, onHistory, onPartners, onEvolution,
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
  onHistory: () => void;
  onPartners: () => void;
  onEvolution: () => void;
}) {
  const activeTask = tasks.find((task) => task.slug === selectedTaskSlug);
  const completedLive = recent.filter((experiment) => experiment.runMode === "live" && experiment.status === "completed" && experiment.baselineRun?.status === "completed" && experiment.challengerRun?.status === "completed" && hasCompleteGrade(experiment.baselineRun.evaluation) && hasCompleteGrade(experiment.challengerRun.evaluation));
  // Illustrative, explicitly selected evidence; the latest matching record is a fallback.
  // Never use a scripted replay as the representative result.
  const latest = completedLive.find((experiment) => experiment.taskSlug === "firecrawl-buildbreak-spec" &&
    experiment.baselineRun?.evaluation && experiment.challengerRun?.evaluation &&
    experiment.challengerRun.evaluation.score > experiment.baselineRun.evaluation.score)
    ?? completedLive.find((experiment) => experiment.taskSlug === selectedTaskSlug) ?? completedLive[0];
  const recommended = activeTask?.recommendedModules ?? [];
  const visibleModules = MODULE_LIST.filter((module) => recommended.includes(module.id));
  const ready = partners.filter((partner) => partner.configured).length;
  const descriptions = CHALLENGE_COPY[selectedTaskSlug];
  return (
    <main id="main-content" className="research-arena">
      <section className="research-intro">
        <div className="research-intro-copy">
          <div className="research-emblem"><FlaskConical size={16} /> <span>The wind tunnel for coding agents</span><span className="research-edition">01</span></div>
          <h1>Same task.<br /><em>Different harness.</em></h1>
          <p>Change the agent, not the task. Watch two coding harnesses work from identical snapshots and measure what actually improves.</p>
          <div className="research-intro-actions">
            {latest ? <button type="button" className="research-primary" onClick={() => onOpenExperiment(latest._id)}><Play size={16} fill="currentColor" /> Inspect a real run <ArrowUpRight size={15} /></button> : <button type="button" className="research-primary" onClick={onConfigure}>Build an experiment <ArrowRight size={16} /></button>}
            <button type="button" className="research-text-button" onClick={onConfigure}><Settings2 size={16} /> Advanced setup</button>
            <button type="button" className="research-text-button" onClick={onEvolution}><GitFork size={16}/> Evolution lab <ArrowRight size={14}/></button>
          </div>
        </div>
        <div className="research-proof">
          <div className="research-proof-head"><div><span className="research-label">Experiment record</span><h2>{latest ? "Featured recorded experiment" : "The research method"}</h2></div>{latest && <span className="research-proof-status"><span className="research-dot" /> Recorded live run</span>}</div>
          {latest ? <>
            <p className="research-proof-name">{latest.title}</p>
            <div className="research-proof-score">
              <div><span className="research-proof-ab research-a">A</span><small>Baseline</small><MetricValue value={score(latest.baselineRun)} /></div>
              <span className="research-vs">vs</span>
              <div><span className="research-proof-ab research-b">B</span><small>Challenger</small><MetricValue value={score(latest.challengerRun)} /></div>
            </div>
            <div className="research-proof-footer"><ShieldCheck size={14} /> Independent checks<span>Single observation; not a causal claim.</span></div>
          </> : <div className="research-method">
            {["Identical task and starting code", "Separate sandbox per harness", "Independent checks and measured costs"].map((item, index) => <div key={item}><span>0{index + 1}</span><Check size={16} />{item}</div>)}
          </div>}
        </div>
      </section>
      <section className="research-evolution-banner"><div><span className="research-label">New / Controlled optimization</span><h2>Find the harness that wins.</h2><p>Let the lab test modules one by one, retain only proven improvements, and validate the champion on a separate coding task.</p></div><button type="button" className="research-primary" onClick={onEvolution}><GitFork size={16}/> Open Evolution Lab <ArrowRight size={14}/></button></section>

      <section className="research-bench" aria-labelledby="bench-heading">
        <header className="research-section-head"><div><span className="research-label">Workbench / New experiment</span><h2 id="bench-heading">Build your comparison</h2></div><button type="button" className="research-text-button" onClick={onHistory}>Experiment history <ArrowUpRight size={14} /></button></header>
        <div className="research-task-grid">
          {tasks.map((task) => {
            const content = CHALLENGE_COPY[task.slug];
            const Icon = task.category === "memory-followup" ? BrainCircuit : task.category === "docs-implementation" ? BookOpen : Scan;
            const selected = selectedTaskSlug === task.slug;
            return <button key={task.slug} type="button" className={`research-task ${selected ? "chosen" : ""}`} aria-pressed={selected} onClick={() => onChooseTask(task.slug)}>
              <span className="research-task-top"><span><Icon size={17} /> {content?.label ?? task.category.replaceAll("-", " ")}</span><span className="research-task-check">{selected ? <Check size={15} /> : null}</span></span>
              <strong>{content?.title ?? task.title}</strong>
              <span>{content?.description ?? task.description}</span>
            </button>;
          })}
          {loading && <p className="research-muted">Loading experiment definitions…</p>}
          {!loading && tasks.length === 0 && <div className="research-empty">No seeded challenges are available. Open advanced setup to enter your own task.</div>}
        </div>

        <div className="research-race-layout">
          <div className="research-race-body">
            <div className="research-experiment-meta"><span><GitFork size={14}/> Identical starting snapshot <b>{activeTask?.snapshotHash?.slice(0, 8) ?? "—"}</b></span><span><span className="research-dot"/> {sandboxBackend} × 2</span></div>
            <div className="research-experiment-meta"><span>Compare with your own OpenAI or Gemini model keys</span><button type="button" className="research-text-button" onClick={onModelKeys}>Models &amp; API keys <ArrowRight size={14}/></button></div>
            <div className="research-lanes">
              <LaneBlueprint harness={baseline} role="baseline" />
              <div className="research-versus" aria-hidden="true">VS</div>
              <LaneBlueprint harness={challenger} role="challenger" />
            </div>
            <div className="research-runbar">
              <div>
                <strong>{configDiff.length === 0 ? "Identical control" : `${configDiff.length} configuration difference${configDiff.length === 1 ? "" : "s"}`}</strong>
                <span>{configDiff.length > 1 ? "Multi-variable comparison — isolate one layer for stronger evidence." : "Compare under the same experimental conditions."}</span>
              </div>
              <button type="button" className="research-primary" disabled={launching || !activeTask || !authenticated || !launchReady} onClick={onLaunch}>
                <Play size={16} fill="currentColor" />
                {launching ? "Provisioning…" : authenticated ? launchReady ? "Run comparison" : "Providers unavailable" : "Preparing guest session…"}
              </button>
            </div>
            <div className="research-access-note">{authenticated ? <>Live runs ready · model budget cap per pair: <b>${(baseline.budgets.maxCostUsd + challenger.budgets.maxCostUsd).toFixed(2)}</b> (other provider and sandbox charges additional).</> : "Guest sessions start automatically. No access token or sign-in is needed."}</div>
            {authenticated && <div className="research-study-controls">
              <label><input type="checkbox" checked={publishDemo} onChange={(e) => onPublishDemo(e.target.checked)} /> Publish this seeded comparison to public history</label>
              {isolatedModule && <div className="research-study-action">
                <div><strong>Isolated study: {moduleTitle(isolatedModule)}</strong><span>3 sequential pairs · up to ${((baseline.budgets.maxCostUsd + challenger.budgets.maxCostUsd) * 3).toFixed(2)} configured model budget; other charges additional.</span></div>
                <button type="button" className="research-primary" onClick={onStudy} disabled={!launchReady || launching}><FlaskConical size={15} /> Run 3-pair study</button>
              </div>}
            </div>}
          </div>
          <aside className="research-modules">
            <header><div><h3>Modular layers</h3><p>Toggle challenger modules. Isolate to test one variable.</p></div><button className="research-text-button" type="button" onClick={onConfigure} aria-label="Configure all modules"><Settings2 size={16} /></button></header>
            {visibleModules.length ? visibleModules.map((module) => {
              const enabled = challenger.enabledModules.includes(module.id);
              const ready = !module.partnerId || partners.some((partner) => partner.id === module.partnerId && partner.configured);
              return <div key={module.id} className="research-module-control">
                <button className="research-module-toggle" type="button" aria-pressed={enabled} onClick={() => onToggleModule(module.id)} disabled={!ready}>
                  <span className={`research-toggle ${enabled ? "enabled" : ""}`}>{enabled && <Check size={12} />}</span><span><strong>{module.shortLabel}</strong><small>{ready ? module.effectSummary : "Provider not configured"}</small></span>
                </button>
                <button type="button" className="research-isolate" onClick={() => onIsolateModule(module.id)} disabled={!ready} aria-label={`Isolate ${module.shortLabel} change`} title={`Isolate ${module.shortLabel}`}><GitFork size={14} /></button>
              </div>;
            }) : <p className="research-muted">Choose a task to see relevant module suggestions.</p>}
            <button className="research-text-button research-more" type="button" onClick={onConfigure}>All {MODULE_LIST.length} modules <ArrowRight size={14} /></button>
          </aside>
        </div>
      </section>
      <footer className="research-footer"><span><ShieldCheck size={15} /> Controlled snapshots. Independent evaluation. No invented results.</span><button type="button" className="research-text-button" onClick={onPartners}><span className="research-dot" /> {ready}/{partners.length || "—"} configured integrations <ArrowUpRight size={14} /></button></footer>
    </main>
  );
}

export function ExperimentScorecard({ baseline, challenger, baselineEvents, challengerEvents, running, replay, legacyReplay }: {
  baseline: LiveRunDoc | null; challenger: LiveRunDoc | null;
  baselineEvents: LiveEventDoc[]; challengerEvents: LiveEventDoc[];
  running: boolean; replay: boolean; legacyReplay?: boolean;
}) {
  if (legacyReplay) return <section className="research-scorecard"><span className="research-label">Legacy scripted replay</span><h2>Illustrative record, not measured evidence</h2><p>Open a published live experiment to inspect actual recorded outcomes. Scripted replay results are excluded from studies.</p></section>;
  const lanes = [{ name: "Baseline", ab: "A", run: baseline, events: baselineEvents }, { name: "Challenger", ab: "B", run: challenger, events: challengerEvents }] as const;
  const bothComplete = baseline?.status === "completed" && challenger?.status === "completed";
  const baselineEval = baseline?.evaluation;
  const challengerEval = challenger?.evaluation;
  const scoreDelta = hasCompleteGrade(baselineEval) && hasCompleteGrade(challengerEval) && baselineEval.evaluatorVersion === challengerEval.evaluatorVersion && baselineEval.totalChecks === challengerEval.totalChecks ? challengerEval.score - baselineEval.score : null;
  const equalScores = scoreDelta === 0;
  const outcome = !bothComplete ? running ? "Experiment in progress" : "Awaiting complete results" : scoreDelta === null ? "No comparable evaluation" : equalScores ? "Equal verified correctness" : scoreDelta > 0 ? "Challenger improved correctness" : "Baseline achieved higher correctness";
  const evidence = lanes.flatMap((lane) => lane.events.filter((ev) => ["browser", "docs", "memory"].includes(ev.kind)).map((event) => ({ event, role: lane.name, ab: lane.ab }))).sort((a, b) => a.event.timestamp - b.event.timestamp);
  return (
    <section className="research-scorecard" aria-label="Experiment results">
      <div className="research-scorehead"><div><span className="research-label">{replay ? "Recorded replay" : running ? "Live observation" : "Experiment record"}</span><h2>{outcome}</h2></div><span className={`research-score-status ${running ? "running" : ""}`}>{running && <span className="research-dot" />}{running ? "Streaming evidence" : "Single-run observation"}</span></div>
      <div className="research-metric-table" aria-label="Measured comparison">
        <div className="research-comparison-head"><span>Harness</span><span>Checks passed</span><span>Elapsed</span><span>Model calls</span><span>Tool calls</span><span>Model cost est.</span></div>
        {lanes.map((lane) => <div key={lane.ab} className={`research-comparison-row research-row-${lane.ab.toLowerCase()}`}>
          <span><span className={`research-proof-ab research-${lane.ab.toLowerCase()}`}>{lane.ab}</span><span>{lane.name}<small>{lane.run?.status ?? "waiting"}</small></span></span>
          <span data-metric="Checks passed"><strong>{score(lane.run)}</strong></span>
          <span data-metric="Elapsed"><strong>{lane.run?.metrics.elapsedMs != null ? `${(lane.run.metrics.elapsedMs / 1000).toFixed(1)}s` : "—"}</strong></span>
          <span data-metric="Model calls">{lane.run?.metrics.modelCalls ?? "—"}</span>
          <span data-metric="Tool calls">{lane.run?.metrics.toolCalls ?? "—"}</span>
          <span data-metric="Model cost">{lane.run?.metrics.estimatedCostUsd == null ? "—" : `$${lane.run.metrics.estimatedCostUsd.toFixed(4)}`}</span>
        </div>)}
      </div>
      {evidence.length > 0 && <div className="research-evidence"><div className="research-evidence-heading"><h3>Module evidence</h3><span>Observed actions, not attribution</span></div><div className="research-evidence-grid">
        {evidence.slice(-4).map(({ event, role, ab }) => {
          const Icon = event.kind === "browser" ? Globe : event.kind === "docs" ? BookOpen : BrainCircuit;
          return <article key={event._id}><span className="research-evidence-icon"><Icon size={16} /></span><div><small>{role} · {event.kind}</small><strong>{event.title}</strong><p>{event.detail}</p></div><span className={`research-proof-ab research-${ab.toLowerCase()}`}>{ab}</span></article>;
        })}
      </div></div>}
    </section>
  );
}
