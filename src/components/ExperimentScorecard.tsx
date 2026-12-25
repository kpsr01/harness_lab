"use client";

import { CheckCircle2, Circle, LoaderCircle, XCircle, Timer, CircleAlert } from "lucide-react";
import { hasCompleteGrade } from "@/lib/grader/validity";
import type { LiveRunDoc } from "@/components/RunLane";
import { LiveElapsed } from "./LiveElapsed";
import { MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import "./comparison.css";

function runLabel(run:LiveRunDoc|null) {
  if(!run)return {short:"Waiting",full:"Waiting",model:""};
  const modules=run.enabledModules.map(id=>MODULE_LIST.find(m=>m.id===id)?.shortLabel??id);
  const full=modules.length?modules.join(", "):"Pi core only";
  const short=modules.length>2?modules.slice(0,2).join(", ")+` +${modules.length-2}`:full;
  const id=run.modelLabel.split("/").at(-1);
  const model=Object.values(PROVIDER_MODELS).flat().find(m=>m.id===id)?.label??run.modelLabel;
  return {short,full,model};
}
function grade(run: LiveRunDoc | null) {
  return run?.status === "completed" && hasCompleteGrade(run.evaluation) ? run.evaluation : null;
}

function Status({ run, replay }: { run: LiveRunDoc | null; replay: boolean }) {
  const status = run?.status ?? "waiting";
  const active = ["provisioning","running","grading"].includes(status) && !replay;
  const Icon = active ? LoaderCircle : status === "completed" ? CheckCircle2 : status === "failed" || status === "cancelled" ? XCircle : Circle;
  return <span className={`cmp-status cmp-status-${status}`}><Icon size={13} className={active ? "cmp-spinning" : undefined}/>{status === "provisioning" ? "Preparing" : status === "grading" ? "Verifying" : status.charAt(0).toUpperCase() + status.slice(1)}</span>;
}

export function ExperimentScorecard({ baseline, challenger, running, replay, legacyReplay }: {
  baseline: LiveRunDoc | null; challenger: LiveRunDoc | null;
  running: boolean; replay: boolean; legacyReplay?: boolean;
}) {
  if (legacyReplay) return <section className="cmp-scorecard"><div className="cmp-overview"><CircleAlert size={17}/><h2>Illustrative replay</h2><p>This scripted record is not measured evidence.</p></div></section>;
  const a = grade(baseline), b = grade(challenger);
  const comparable = !!a && !!b && a.totalChecks === b.totalChecks && a.evaluatorVersion === b.evaluatorVersion;
  const aTime = baseline?.metrics.elapsedMs, bTime = challenger?.metrics.elapsedMs;
  const equal = comparable && a!.passedChecks === b!.passedChecks;
  const finiteTime = typeof aTime === "number" && typeof bTime === "number" && aTime > 0 && bTime > 0;
  const reduction = equal && finiteTime && bTime! < aTime! ? Math.round((1 - bTime! / aTime!) * 100) : 0;
  const aReduction = equal && finiteTime && aTime! < bTime! ? Math.round((1 - aTime! / bTime!) * 100) : 0;
  const delta = comparable ? b!.passedChecks - a!.passedChecks : 0;
  const outcome = running ? "Experiment running" : !comparable ? "No comparable completed results" : reduction > 0 ? `Harness 2: ${reduction}% less time, same correctness.` : aReduction > 0 ? `Harness 1: ${aReduction}% less time, same correctness.` : equal ? "Equal verified correctness" : `Harness ${delta > 0 ? 2 : 1} passed ${Math.abs(delta)} more check${Math.abs(delta) === 1 ? "" : "s"}.`;
  const winner = delta > 0 ? challenger : baseline;
  const loser = delta > 0 ? baseline : challenger;
  const timeTradeoff = comparable && delta !== 0 && finiteTime ? `The run with more passing checks took ${winner!.metrics.elapsedMs! > loser!.metrics.elapsedMs! ? "longer" : winner!.metrics.elapsedMs! < loser!.metrics.elapsedMs! ? "less time" : "the same time"}` : null;
  const costTradeoff = winner?.metrics.estimatedCostUsd != null && loser?.metrics.estimatedCostUsd != null ? winner.metrics.estimatedCostUsd > loser.metrics.estimatedCostUsd ? "had higher estimated model cost" : winner.metrics.estimatedCostUsd < loser.metrics.estimatedCostUsd ? "had lower estimated model cost" : "had equal estimated model cost" : null;
  const lanes = [{role:"baseline",title:"Harness 1",run:baseline,evaluation:a},{role:"challenger",title:"Harness 2",run:challenger,evaluation:b}] as const;
  return <section className="cmp-scorecard" aria-label="Experiment results">
    <div className="cmp-overview"><h2>{outcome}</h2><span>{running ? "Live" : replay ? "Recorded run" : "Single paired run"}</span></div>
    {timeTradeoff && <p className="cmp-tradeoff">{timeTradeoff}{costTradeoff ? ` and ${costTradeoff}` : ""}. Single paired run; not a general performance claim.</p>}
    <div className="cmp-lane-summary">
      {lanes.map(({role,title,run,evaluation})=><article className={`cmp-summary cmp-summary-${role}`} key={role}>
        <header><span className="cmp-lane-name"><span className="cmp-lane-marker">{role === "baseline" ? "1" : "2"}</span>{title}</span><Status run={run} replay={replay}/></header>
        <div className="cmp-harness-label">{runLabel(run).model&&<span title={run?.modelLabel}>{runLabel(run).model} · </span>}<span title={runLabel(run).full}>{runLabel(run).short}</span></div>
        <dl className="cmp-stats"><div><dt><Timer size={12}/> {run?.status === "completed" ? "Coding time" : running ? "Run clock" : "Elapsed"}</dt><dd><LiveElapsed source={run} replay={replay}/></dd></div><div><dt>Checks passed</dt><dd>{evaluation ? <>{evaluation.passedChecks}<small>/{evaluation.totalChecks}</small></> : "—"}</dd></div><div><dt>Model cost (est.)</dt><dd className="cmp-cost">{run?.metrics.estimatedCostUsd == null ? "—" : `$${run.metrics.estimatedCostUsd.toFixed(4)}`}</dd></div></dl>
        {evaluation && <div className="cmp-check-track" aria-hidden="true"><i style={{width:`${Math.max(0,Math.min(100, evaluation.passedChecks / evaluation.totalChecks * 100))}%`}}/></div>}
      </article>)}
    </div>
    {running && <p className="cmp-footnote">Run clocks include setup and verification; completed coding times use recorded model-run metrics.</p>}
  </section>;
}
