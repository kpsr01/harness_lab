"use client";

import { useCallback, useEffect, useState } from "react";
import { createBaselineHarness, PROVIDER_MODELS } from "@/lib/modules/registry";
import { TEST_BUDGETS, TEST_MODEL } from "@/lib/modules/examples";
import { dollars, seconds } from "@/lib/trace/lane";
import { taskName, toolInline, TOOLS } from "@/lib/copy";
import type { HarnessConfig, ModuleId } from "@/lib/types/harness";

interface Score { passedChecks?: number | null; totalChecks?: number | null; elapsedMs?: number | null; costUsd?: number | null }
interface Trial { kind: "training" | "holdout"; module?: string; status: string; decision?: string; baseline?: Score; variant?: Score; experimentId?: string; readToken?: string }
interface Study {
  _id: string; status: string; trainingTaskSlug: string; holdoutTaskSlug: string; baseline: HarnessConfig; champion?: HarnessConfig;
  rounds: number; objective: "correctness" | "cost" | "latency"; trials: Trial[]; createdAt: number; error?: string; publishedAt?: number;
}

const over = (status: string) => ["completed", "failed", "cancelled"].includes(status);
const score = (value?: Score) => value?.passedChecks != null && value.totalChecks != null ? `${value.passedChecks} of ${value.totalChecks}` : "–";
const detail = (value?: Score) => value?.elapsedMs != null ? `${seconds(value.elapsedMs)}, ${dollars(value.costUsd)}` : "";
const GOALS = { correctness: "pass more checks", cost: "cost less", latency: "finish sooner" } as const;
const CHOICES: ModuleId[] = ["code_search", "verification_loop", "plan_mode", "diff_inspector"];

function outcome(trial: Trial): string {
  if (trial.decision === "accepted") return "Kept";
  if (trial.decision === "rejected") return "Dropped";
  if (trial.decision === "validated") return "Held up";
  if (trial.decision === "regressed") return "Didn’t hold up";
  if (trial.decision === "unchanged") return "No clear gain";
  if (trial.decision === "inconclusive") return "Unclear";
  return trial.status === "running" ? "Running" : trial.status === "reserved" ? "Up next" : "Stopped";
}

function StudyView({ study, onOpen }: { study: Study; onOpen: (id: string, readToken?: string) => void }) {
  const training = study.trials.filter(trial => trial.kind === "training");
  const holdout = study.trials.find(trial => trial.kind === "holdout");
  const kept = study.champion?.enabledModules ?? [];
  const row = (trial: Trial, title: string, key: string | number) => <li key={key} className={`trial is-${trial.decision ?? trial.status}`}>
    <div className="trial-name"><strong>{title}</strong>{trial.experimentId && <button type="button" className="link" onClick={() => onOpen(trial.experimentId!, trial.readToken)}>Watch it</button>}</div>
    <div data-label="Without it"><strong>{score(trial.baseline)}</strong><small>{detail(trial.baseline)}</small></div>
    <div data-label="With it"><strong>{score(trial.variant)}</strong><small>{detail(trial.variant)}</small></div>
    <span className="trial-outcome">{outcome(trial)}</span>
  </li>;
  return <section className="study" aria-label="Search result">
    <p className="study-goal">Goal: {GOALS[study.objective]}. Practice job: {taskName(study.trainingTaskSlug).toLowerCase()}.</p>
    <div className="trial-head" aria-hidden="true"><span>Tool tried</span><span>Without it</span><span>With it</span><span>Decision</span></div>
    <ol className="trials">{training.map((trial, index) => row(trial, TOOLS[trial.module as ModuleId]?.name ?? "Next tool", index))}</ol>
    <h2>Then a job it had never seen</h2>
    <ol className="trials">{holdout ? row(holdout, taskName(study.holdoutTaskSlug), "holdout") : <li className="trial"><div className="trial-name"><strong>{taskName(study.holdoutTaskSlug)}</strong></div><span className="trial-outcome">{over(study.status) ? "Not reached" : "Up next"}</span></li>}</ol>
    {holdout?.decision && <p className="study-end">{holdout.decision === "validated" ? `The agent with ${kept.map(toolInline).join(" and ")} also did better on the new job.`
      : holdout.decision === "regressed" ? `The agent with ${kept.map(toolInline).join(" and ")} looked better in practice, then did worse on the new job. That’s why the last test exists.`
      : "The winner did about the same as the plain agent on the new job."}</p>}
    {study.error && <p className="problem">{study.error}</p>}
  </section>;
}

export function Tune({ studyId, published, sessionReady, serverModel, toolReady, onNavigate, onOpen }: {
  studyId?: string; published: Study[] | undefined; sessionReady: boolean; serverModel: boolean;
  toolReady: (id: ModuleId) => boolean; onNavigate: (id?: string) => void; onOpen: (id: string, readToken?: string) => void;
}) {
  const [study, setStudy] = useState<Study | null>(null);
  const [mine, setMine] = useState(false);
  const [tools, setTools] = useState<ModuleId[]>(["code_search", "verification_loop"]);
  const [goal, setGoal] = useState<Study["objective"]>("cost");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cap = (tools.length + 1) * 2 * TEST_BUDGETS.maxCostUsd;

  const load = useCallback(async (id: string) => {
    let response = await fetch(`/api/evolution/${encodeURIComponent(id)}`, { cache: "no-store" });
    const owned = response.ok;
    if (!owned) response = await fetch(`/api/evolution/${encodeURIComponent(id)}/public`, { cache: "no-store" });
    if (!response.ok) throw new Error("This search is private to the browser that started it.");
    const data = await response.json() as { study?: Study } & Study;
    setMine(owned);
    return data.study ?? data;
  }, []);

  useEffect(() => {
    setStudy(null); setError(null);
    if (!studyId) return;
    let open = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await load(studyId);
        if (!open) return;
        setStudy(next);
        if (!over(next.status)) timer = setTimeout(poll, 2200);
      } catch (cause) { if (open) setError(cause instanceof Error ? cause.message : "This search couldn’t be loaded."); }
    };
    void poll();
    return () => { open = false; clearTimeout(timer); };
  }, [studyId, load]);

  const start = async () => {
    setBusy(true); setError(null);
    try {
      const baseline = createBaselineHarness();
      baseline.model = { ...TEST_MODEL };
      baseline.budgets = { ...TEST_BUDGETS };
      const response = await fetch("/api/evolution", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        baseline, trainingTaskSlug: "config-resolution-navigation", holdoutTaskSlug: "queue-recovery-holdout",
        modules: tools, rounds: tools.length, budgetUsd: Math.round(cap * 100) / 100, objective: goal, authorize: agreed,
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The search couldn’t start.");
      onNavigate(data.studyId);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The search couldn’t start."); }
    finally { setBusy(false); }
  };
  const act = async (action: "cancel" | "publish") => {
    if (action === "publish" && !window.confirm("Publish this search? Anyone can then see its tools, jobs, scores, times and costs.")) return;
    const response = await fetch(`/api/evolution/${encodeURIComponent(studyId!)}/${action}`, { method: "POST" }).catch(() => null);
    if (!response?.ok) { setError("That didn’t work. Try again in a moment."); return; }
    setStudy(await load(studyId!));
  };

  const shown = study ?? (!studyId ? published?.[0] ?? null : null);
  return <main className="page tune">
    <h1>Let the agent find its own tools</h1>
    <p className="lead">It tries one tool at a time, keeps the ones that help, then sits a final test on a job it has never seen.</p>
    {error && <p className="problem" role="alert">{error}</p>}
    {shown ? <StudyView study={shown} onOpen={onOpen} /> : !error && (studyId || published === undefined) ? <p className="loading" role="status">Loading…</p> : null}
    {study && <div className="study-actions">
      {mine && !over(study.status) && <button type="button" className="button" onClick={() => act("cancel")}>Stop</button>}
      {mine && study.status === "completed" && !study.publishedAt && <button type="button" className="button" onClick={() => act("publish")}>Publish this search</button>}
      <button type="button" className="button" onClick={() => onNavigate(undefined)}>Start another</button>
    </div>}
    {!studyId && <section className="tune-form">
      <h2>Run a new search</h2>
      <fieldset><legend>Tools it may try</legend>{CHOICES.map(id => <label className="tick" key={id}><input type="checkbox" checked={tools.includes(id)} disabled={!toolReady(id)} onChange={() => setTools(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id])} /> {TOOLS[id].name}</label>)}</fieldset>
      <fieldset><legend>Keep a tool if it helps the agent</legend>{(Object.keys(GOALS) as Array<keyof typeof GOALS>).map(id => <label className="tick" key={id}><input type="radio" name="goal" checked={goal === id} onChange={() => setGoal(id)} /> {GOALS[id]}</label>)}</fieldset>
      <label className="tick"><input type="checkbox" checked={agreed} onChange={event => setAgreed(event.target.checked)} /> Use up to ${cap.toFixed(2)} of this site’s model credit</label>
      <button type="button" className="button primary" disabled={busy || !sessionReady || !serverModel || !agreed || tools.length === 0} onClick={start}>{busy ? "Starting…" : "Start the search"}</button>
      <small>{(tools.length + 1) * 2} runs with {PROVIDER_MODELS.anthropic.find(model => model.id === TEST_MODEL.modelId)?.label}. You can close the page while it works.</small>
    </section>}
  </main>;
}
export type { Study };
