"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { laneTitle, Tunnel } from "./Tunnel";
import { GuessBar, GuessResult, type Pick } from "./Guess";
import { answerOf, toLane, verdict, type Lane } from "@/lib/trace/lane";
import { EXAMPLES, type ExampleId } from "@/lib/modules/examples";
import { TASKS, TOOLS, taskName } from "@/lib/copy";

export interface Recording { id: string; at: number; a: Lane; b: Lane }
type Seen = Partial<Record<ExampleId, Pick | "skipped">>;

function visitorId(): string {
  const key = "harness-visitor";
  try {
    const known = localStorage.getItem(key);
    if (known) return known;
    const made = crypto.randomUUID();
    localStorage.setItem(key, made);
    return made;
  } catch { return crypto.randomUUID(); }
}

export function Showcase({ recordings, ready, busy, onRun, onOpen, onBuild }: {
  recordings: Record<string, Recording | undefined>;
  ready: (id: ExampleId) => boolean;
  busy: boolean;
  onRun: (id: ExampleId) => void;
  onOpen: (experimentId: string) => void;
  onBuild: () => void;
}) {
  const [selected, setSelected] = useState<ExampleId>("docs");
  const [seen, setSeen] = useState<Seen>({});
  const cast = useMutation(api.guesses.cast);
  const example = EXAMPLES.find(item => item.id === selected)!;
  // The server sends the recordings with the page. If it couldn't, read this one here.
  const fallback = useQuery(api.experiments.getExperimentLiveState, recordings[example.record] ? "skip" : { experimentId: example.record as Id<"experiments"> });
  const recording = useMemo((): Recording | undefined => {
    const sent = recordings[example.record];
    if (sent || !fallback) return sent;
    const a = toLane(fallback.baselineRun, fallback.baselineEvents), b = toLane(fallback.challengerRun, fallback.challengerEvents);
    return a?.grade && b?.grade ? { id: example.record, at: fallback.experiment.createdAt, a, b } : undefined;
  }, [recordings, example.record, fallback]);
  const a = recording?.a ?? null, b = recording?.b ?? null;
  const result = verdict(a, b);
  const answer = answerOf(a, b);
  const guess = seen[selected];
  // The words wait for the smoke to settle.
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!guess) { setTold(false); return; }
    const timer = setTimeout(() => setTold(true), window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1500);
    return () => clearTimeout(timer);
  }, [guess, selected]);

  const moveTab = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const { key } = event;
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
    event.preventDefault();
    const target = key === "Home" ? 0 : key === "End" ? EXAMPLES.length - 1 : (index + (key === "ArrowRight" ? 1 : -1) + EXAMPLES.length) % EXAMPLES.length;
    const id = EXAMPLES[target].id;
    setSelected(id);
    document.getElementById(`tab-${id}`)?.focus();
  };

  const decide = (pick: Pick | "skipped") => {
    setSeen(current => ({ ...current, [selected]: pick }));
    if (pick !== "skipped") cast({ experimentId: example.record as Id<"experiments">, visitor: visitorId(), pick }).catch(() => {});
  };
  const next = EXAMPLES.find(item => !seen[item.id]);
  const guessed = EXAMPLES.filter(item => seen[item.id] && seen[item.id] !== "skipped");
  const right = guessed.filter(item => seen[item.id] === item.answer).length;

  return <section className="showcase">
    <div className="hero">
      <h1>Guess what one extra tool does to a coding agent</h1>
      <p>Two copies of the same agent did the same job. One had a tool the other didn’t.</p>
    </div>
    <div className="tool-tabs" role="tablist" aria-label="Extra tool">
      {EXAMPLES.map((item, index) => <button key={item.id} type="button" role="tab" id={`tab-${item.id}`} aria-selected={item.id === selected} aria-controls="showcase-run" tabIndex={item.id === selected ? 0 : -1} onKeyDown={event => moveTab(event, index)} onClick={() => setSelected(item.id)}>
        <strong>{TOOLS[item.module].name}</strong><span>{TOOLS[item.module].by}</span>
      </button>)}
    </div>
    <div id="showcase-run" role="tabpanel" aria-labelledby={`tab-${selected}`}>
      <Tunnel key={selected} a={a} b={b} checks={TASKS[example.task].checks} job={taskName(example.task)} recordedAt={recording?.at} autoPlay={!guess} sealed={!guess} />
      <div className="answer" aria-live="polite">
        {!recording ? <p className="loading">{fallback === null ? "This recording can’t be loaded right now." : "Loading the recorded run…"}</p>
          : !guess ? <GuessBar titles={[laneTitle("a", a, b), laneTitle("b", b, a)]} onPick={decide} onSkip={() => decide("skipped")} />
          : !told ? <p className="loading">Grading…</p>
          : <div className="verdict">
            <div>
              <GuessResult pick={guess === "skipped" ? null : guess} answer={answer} experimentId={example.record} />
              <h2>{result.headline} {result.cost && <span>{result.cost}</span>}</h2>
              <p>{example.note} {example.repeats.length > 0 && <>See <button type="button" className="link" onClick={() => onOpen(example.repeats[0]!)}>run 2</button> and <button type="button" className="link" onClick={() => onOpen(example.repeats[1]!)}>run 3</button>.</>}</p>
            </div>
            <div className="verdict-actions">
              {next ? <button type="button" className="button primary" onClick={() => setSelected(next.id)}>Next: {TOOLS[next.module].inline}</button>
                : <button type="button" className="button primary" onClick={onBuild}>{guessed.length === EXAMPLES.length ? `${right} of ${EXAMPLES.length} right. Try your own` : "Try your own"}</button>}
              <button type="button" className="button" onClick={() => onOpen(example.record)}>See what they did</button>
              <button type="button" className="button" disabled={busy || !ready(selected)} onClick={() => onRun(selected)}>{busy ? "Starting…" : "Run it live"}</button>
            </div>
          </div>}
      </div>
    </div>
  </section>;
}
