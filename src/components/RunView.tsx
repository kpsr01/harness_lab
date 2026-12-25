"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { laneTitle, Tunnel } from "./Tunnel";
import { Output } from "./Output";
import { useEventArchive } from "./useEventArchive";
import { GuessBar, GuessResult, Quiet, type Pick } from "./Guess";
import { recordNote } from "@/lib/modules/examples";
import { PROVIDER_MODELS } from "@/lib/modules/registry";
import { answerOf, dollars, isActive, seconds, toLane, verdict, type EventLike, type Lane, type RunLike } from "@/lib/trace/lane";
import { TASKS, taskName } from "@/lib/copy";
import type { HarnessConfig, ModuleId } from "@/lib/types/harness";

export interface RunDoc extends RunLike { _id: string; diffPreview?: string; uiSnapshotJson?: string; changedFiles: string[]; sandboxBackend: string }
export interface Settled { id: string; a: Lane; b: Lane }
type Tab = "output" | "checks" | "steps";

const modelName = (label: string) => Object.values(PROVIDER_MODELS).flat().find(model => model.id === label.split("/").at(-1))?.label ?? label;

function Checks({ a, b, titles }: { a: Lane | null; b: Lane | null; titles: [string, string] }) {
  const names = [...new Set([...(a?.grade?.checks ?? []), ...(b?.grade?.checks ?? [])].map(check => check.name))];
  if (names.length === 0) return <p className="empty">The checks run on a clean machine after each agent finishes.</p>;
  const find = (lane: Lane | null, name: string) => lane?.grade?.checks.find(check => check.name === name);
  const cell = (check?: { passed: boolean }) => <td className={check ? check.passed ? "pass" : "fail" : ""}>{check ? check.passed ? "Passed" : "Failed" : "–"}</td>;
  return <table className="checks">
    <thead><tr><th scope="col">Check</th><th scope="col">{titles[0]}</th><th scope="col" className="is-b">{titles[1]}</th></tr></thead>
    <tbody>{names.map(name => {
      const left = find(a, name), right = find(b, name);
      const why = [left, right].find(check => check && !check.passed && check.detail);
      return <tr key={name}><th scope="row">{why ? <details><summary>{name}</summary><p>{why.detail}</p></details> : name}</th>{cell(left)}{cell(right)}</tr>;
    })}</tbody>
  </table>;
}

function Steps({ a, b, titles }: { a: Lane | null; b: Lane | null; titles: [string, string] }) {
  return <div className="pair">{[a, b].map((lane, index) => <div key={index}>
    <h3 className={index ? "is-b" : ""}>{titles[index]}</h3>
    {!lane?.steps.length ? <p className="empty">No steps yet.</p> : <ol className="steps">
      {[...lane.steps.map(step => ({ at: step.start, step, note: "" })), ...lane.notes.map(note => ({ at: note.at, step: null, note: note.text }))]
        .sort((x, y) => x.at - y.at).map((item, row) => <li key={row} className={item.step ? `step-${item.step.kind} ${item.step.failed ? "is-failed" : ""}` : "is-note"}>
          <time>{seconds(item.at)}</time>
          {!item.step ? <p>{item.note}</p> : item.step.detail ? <details><summary>{item.step.kind === "run" ? <code>{item.step.label}</code> : item.step.label}</summary><pre>{item.step.detail}</pre></details>
            : <p>{item.step.kind === "run" ? <code>{item.step.label}</code> : item.step.label}</p>}
        </li>)}
    </ol>}
  </div>)}</div>;
}

const REPO = "https://github.com/kpsr01/harness_lab";
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const SERVICE: Record<string, { name: string; did: (count: number) => string }> = {
  daytona: { name: "Daytona", did: count => count > 1 ? "Gave each agent its own machine" : "Gave the agent a machine" },
  instabox: { name: "Instabox", did: count => count > 1 ? "Gave each agent its own machine" : "Gave the agent a machine" },
  mastra: { name: "Mastra", did: () => "Ran the two agents as a pair" },
  firecrawl: { name: "Firecrawl", did: count => `Answered ${plural(count, "docs request", "docs requests")}` },
  anchorbrowser: { name: "Anchor Browser", did: count => `Ran ${plural(count, "browser check", "browser checks")}` },
  supermemory: { name: "Supermemory", did: count => `Answered ${plural(count, "memory request", "memory requests")}` },
};

/** Counted by Convex from the stored events, so it covers the whole run. */
function Receipts({ experimentId, readToken }: { experimentId: Id<"experiments">; readToken?: string }) {
  const receipt = useQuery(api.evidence.forExperiment, { experimentId, ...(readToken ? { readToken } : {}) });
  if (!receipt) return null;
  return <section className="receipts">
    <h2>What ran behind this test</h2>
    <table><thead><tr><th scope="col">Service</th><th scope="col">What it did</th><th scope="col">Called through</th></tr></thead><tbody>
      {receipt.services.map(({ id, via, source, answered, failed }) => <tr key={id}>
        <th scope="row">{SERVICE[id]?.name ?? id}</th>
        <td>{answered > 0 && SERVICE[id]?.did(answered)}{failed > 0 && <span className="fail">{answered > 0 ? ", " : ""}{plural(failed, "failure", "failures")}</span>}</td>
        <td><a href={`${REPO}/blob/main/${source}`}><code>{via}</code></a></td>
      </tr>)}
      <tr><th scope="row">Convex</th><td>Recorded {receipt.complete ? "" : "more than "}{plural(receipt.events, "event", "events")} and streamed them here</td><td><a href={`${REPO}/tree/main/convex`}><code>convex</code></a></td></tr>
    </tbody></table>
  </section>;
}

export function RunView({ id, readToken, manageToken, series, onHome, onAgain, onSettled }: {
  id: string; readToken?: string; manageToken?: string;
  series: { total: number; done: Settled[] } | null;
  onHome: () => void;
  onAgain: (setup: { taskSlug: string; baseline: HarnessConfig; challenger: HarnessConfig; memoryMode: "cold" | "warm" | "held_out" }) => void;
  onSettled: (result: Settled) => void;
}) {
  const experimentId = id as Id<"experiments">;
  const state = useQuery(api.experiments.getExperimentLiveState, { experimentId, ...(readToken ? { readToken } : {}) });
  const archive = useEventArchive({ experimentId, readToken, state });
  const [tab, setTab] = useState<Tab | null>(null);
  const [copied, setCopied] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [guess, setGuess] = useState<Pick | null>(null);
  const settled = useRef<string | null>(null);

  const a = useMemo(() => toLane(state?.baselineRun as RunDoc | null ?? null, archive.baselineEvents), [state?.baselineRun, archive.baselineEvents.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = useMemo(() => toLane(state?.challengerRun as RunDoc | null ?? null, archive.challengerEvents), [state?.challengerRun, archive.challengerEvents.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const live = !!state && (isActive(a) || isActive(b) || ["queued", "running"].includes(state.experiment.status));
  const wasLive = useRef(false);
  if (live) wasLive.current = true;

  useEffect(() => { if (archive.hasOlder && !archive.loading && !archive.error && !live) void archive.loadOlder(); }, [archive, live]);
  useEffect(() => {
    if (!state || live || !a || !b || !wasLive.current || settled.current === id) return;
    settled.current = id;
    onSettled({ id, a, b });
  }, [state, live, a, b, id, onSettled]);

  if (state === undefined) return <main className="page"><p className="loading" role="status">Loading the run…</p></main>;
  if (state === null) return <main className="page"><h1>You can’t open this run here</h1><p>It’s private to the browser that started it, or it no longer exists.</p><button type="button" className="button" onClick={onHome}>Go to the home page</button></main>;

  const { experiment } = state;
  const job = taskName(experiment.taskSlug, experiment.title);
  const titles: [string, string] = [laneTitle("a", a, b), laneTitle("b", b, a)];
  const result = verdict(a, b);
  const visual = ["react-kanban-bugfix", "responsive-incident-dashboard", "frontend-forge-build", "clinic-accessibility-repair", "checkout-release-audit"].includes(experiment.taskSlug) || experiment.taskSlug.startsWith("custom");
  const shown = tab ?? (live ? "steps" : visual ? "output" : "checks");
  const models = [...new Set([a?.model, b?.model].filter((model): model is string => !!model).map(modelName))];
  const other = experiment.changedVariables.filter(item => !(item.category === "module" && item.baselineValue === "off"));

  const config = (saved: typeof state.baselineHarness): HarnessConfig | null => {
    if (!saved) return null;
    try {
      return { name: saved.name, slug: saved.slug, version: saved.version, description: saved.description, systemPrompt: saved.systemPrompt, model: saved.model,
        toolExecutionMode: saved.toolExecutionMode, enabledModules: saved.enabledModules as ModuleId[], moduleOptions: JSON.parse(saved.moduleOptionsJson), budgets: saved.budgets };
    } catch { return null; }
  };
  const baseline = config(state.baselineHarness), challenger = config(state.challengerHarness);
  const canRepeat = !live && !!TASKS[experiment.taskSlug] && baseline && challenger && experiment.runMode === "live";

  const stop = async () => {
    const response = await fetch(`/api/experiments/${id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ readToken: manageToken ?? readToken }) }).catch(() => null);
    if (!response?.ok) setProblem("The run couldn’t be stopped. It ends by itself at its time limit.");
  };
  const download = async () => {
    setProblem(null);
    try {
      const response = await fetch("/api/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ harness: challenger }) });
      const bundle = await response.json();
      if (!response.ok) throw new Error(bundle.error);
      const url = URL.createObjectURL(new Blob([bundle.typescriptCode], { type: "text/plain" }));
      Object.assign(document.createElement("a"), { href: url, download: bundle.filename }).click();
      URL.revokeObjectURL(url);
    } catch { setProblem("The agent couldn’t be downloaded. Try again in a moment."); }
  };
  const share = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/?experiment=${id}`); setCopied(true); setTimeout(() => setCopied(false), 1800); }
    catch { setProblem("Copy the address from your browser to share this run."); }
  };

  return <main className="page run">
    <header className="run-head">
      <div>
        {!live && result.settled && a?.grade && b?.grade && <GuessResult pick={guess} answer={answerOf(a, b)} />}
        <h1>{live ? "Two agents are working on it" : result.headline || "This run stopped early."} {result.cost && <span>{result.cost}</span>}</h1>
        <p>{models.join(" and ")}{models.length === 1 && " on both sides"}.{other.length > 0 && ` Also different: ${other.map(item => item.field.toLowerCase()).join(", ")}.`}{readToken && " Private to this browser."}</p>
        {!live && recordNote(id) && <p className="run-note">{recordNote(id)}</p>}
      </div>
      <div className="run-actions">
        {live && (manageToken || readToken) && <button type="button" className="button" onClick={stop}>Stop</button>}
        {canRepeat && <button type="button" className="button primary" onClick={() => onAgain({ taskSlug: experiment.taskSlug, baseline: baseline!, challenger: challenger!, memoryMode: experiment.memoryMode })}>Run it again</button>}
        {!live && !readToken && <button type="button" className="button" onClick={share}>{copied ? "Copied" : "Copy link"}</button>}
        {!live && challenger && <button type="button" className="button" onClick={download} title="A script you can run, with the tools and limits this agent had">Download agent B</button>}
      </div>
    </header>
    {problem && <p className="problem" role="alert">{problem}</p>}
    <Tunnel big a={a} b={b} checks={TASKS[experiment.taskSlug]?.checks ?? 6} job={job} recordedAt={experiment.createdAt} />
    {live && !guess && !a?.grade && !b?.grade && <div className="answer"><GuessBar question="Which one will pass more checks?" titles={titles} onPick={setGuess} /></div>}
    {live && guess && <p className="guess-made">Your guess: <strong>{guess === "same" ? "same score" : titles[guess === "a" ? 0 : 1]}</strong></p>}
    {series && series.total > 1 && <table className="series"><caption>{series.done.length < series.total ? `Run ${series.done.length + 1} of ${series.total}` : `All ${series.total} runs`}</caption>
      <thead><tr><th scope="col">Run</th><th scope="col">{titles[0]}</th><th scope="col" className="is-b">{titles[1]}</th></tr></thead>
      <tbody>{series.done.map((item, index) => <tr key={item.id}><th scope="row">{index + 1}</th>{[item.a, item.b].map((lane, side) => <td key={side}>{lane.grade ? `${lane.grade.passed} of ${lane.grade.total}` : "No grade"}, {seconds(lane.elapsedMs)}, {dollars(lane.costUsd)}</td>)}</tr>)}</tbody>
    </table>}
    <nav className="tabs" aria-label="Details of the run">
      {([["output", "What they built"], ["checks", "Checks"], ["steps", "Every step"]] as const).map(([key, label]) => <button key={key} type="button" aria-pressed={shown === key} onClick={() => setTab(key)}>{label}</button>)}
    </nav>
    {shown === "output" ? <Output taskSlug={experiment.taskSlug} baseline={state.baselineRun as RunDoc | null} challenger={state.challengerRun as RunDoc | null} titles={titles} />
      : shown === "checks" ? <Checks a={a} b={b} titles={titles} /> : <Steps a={a} b={b} titles={titles} />}
    {!live && <Quiet><Receipts experimentId={experimentId} readToken={readToken} /></Quiet>}
  </main>;
}
