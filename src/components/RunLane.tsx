"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Terminal,
  FileCode2,
  Brain,
  Globe,
  BookOpen,
  ShieldCheck,
  Activity,
  ExternalLink,
} from "lucide-react";

export interface LiveRunDoc {
  _id: string;
  role: "baseline" | "challenger";
  harnessName: string;
  harnessVersion: number;
  modelLabel: string;
  enabledModules: string[];
  sandboxBackend: string;
  sandboxId?: string;
  previewUrl?: string;
  status: string;
  startedAt?: number;
  completedAt?: number;
  metrics: {
    elapsedMs: number;
    modelCalls: number;
    toolCalls: number;
    inputTokens: number | null;
    outputTokens: number | null;
    cachedTokens: number | null;
    reasoningTokens: number | null;
    estimatedCostUsd: number | null;
  };
  evaluation?: {
    passed: boolean;
    score: number;
    totalChecks: number;
    passedChecks: number;
    evaluatorVersion: string;
    summary: string;
    checks: Array<{
      id: string;
      name: string;
      category: "functional" | "ui" | "regression" | "security";
      passed: boolean;
      durationMs: number;
      detail: string;
    }>;
  };
  changedFiles: string[];
  diffPreview?: string;
  uiSnapshotJson?: string;
  errorMessage?: string;
}

export interface LiveEventDoc {
  _id: string;
  seq: number;
  timestamp: number;
  kind: string;
  title: string;
  detail: string;
  toolName?: string;
  payloadJson?: string;
}

function formatTokens(
  input: number | null,
  output: number | null,
  cached: number | null,
): string {
  if (input === null && output === null) return "N/A";
  const inStr = (input ?? 0).toLocaleString();
  const outStr = (output ?? 0).toLocaleString();
  if (cached && cached > 0) {
    return `${inStr} / ${outStr} (${Math.round(cached / 1000)}k cache)`;
  }
  return `${inStr} / ${outStr}`;
}

function EventIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "terminal":
      return <Terminal size={13} color="#38bdf8" />;
    case "file_change":
      return <FileCode2 size={13} color="#34d399" />;
    case "memory":
      return <Brain size={13} color="#a78bfa" />;
    case "browser":
      return <Globe size={13} color="#fbbf24" />;
    case "docs":
      return <BookOpen size={13} color="#22d3ee" />;
    case "eval":
      return <ShieldCheck size={13} color="#10b981" />;
    case "error":
      return <XCircle size={13} color="#f43f5e" />;
    default:
      return <Activity size={13} color="#94a3b8" />;
  }
}

export function RunLane({
  role, run, events, placeholderTitle, placeholderModules, view,
}: {
  role: "baseline" | "challenger";
  run: LiveRunDoc | null;
  events: LiveEventDoc[];
  placeholderTitle: string;
  placeholderModules: string[];
  view?: "stream" | "eval" | "diff";
}) {
  const [manualTab, setTab] = useState<"stream" | "eval" | "diff">("stream");
  const tab = view ?? manualTab;
  const scrollRef = useRef<HTMLDivElement>(null);
  const evalData = run?.evaluation;
  const isActive = run && ["provisioning","running","grading"].includes(run.status);
  const latest = events.at(-1);
  // Follow live output only when the user was already at the bottom.
  const followRef = useRef(true);
  useEffect(() => {
    if (tab === "stream" && isActive && followRef.current && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [latest?._id, tab, isActive]);
  return <section className="cmp-activity-lane">
    <header className="cmp-activity-header">
      <strong>Harness {role === "baseline" ? "1" : "2"}</strong>
      {run?.previewUrl && /^(https?:\/\/|\/api\/preview\/)/i.test(run.previewUrl) && <a href={run.previewUrl} target="_blank" rel="noreferrer">Preview <ExternalLink size={12}/></a>}
      <span>{run ? run.modelLabel : placeholderTitle}</span>
    </header>
    <div className="cmp-activity-meta">
      <span>{run ? `${run.metrics.modelCalls} model calls · ${run.metrics.toolCalls} tools` : placeholderModules.join(", ") || "Core tools"}</span>
      {run && <span title="Input / output tokens">{formatTokens(run.metrics.inputTokens,run.metrics.outputTokens,run.metrics.cachedTokens)} tokens</span>}
    </div>
    {!view && <div className="lane-tabs">{(["stream","eval","diff"] as const).map(v=><button type="button" className={`tab-btn ${tab===v?"active":""}`} key={v} onClick={()=>setTab(v)}>{v==="stream"?"Activity":v==="eval"?"Verification":"Files"}</button>)}</div>}
    <div className="cmp-event-stream" ref={scrollRef} onScroll={e=>{const n=e.currentTarget;followRef.current=n.scrollHeight-n.scrollTop-n.clientHeight<50}}>
      {run?.errorMessage && <div className="cmp-event-row cmp-event-error"><strong>Execution error</strong><pre>{run.errorMessage}</pre></div>}
      {tab === "stream" && (events.length === 0 ? <p className="cmp-empty">Waiting for the first event.</p> : events.map(ev=><div className="cmp-event-row" key={ev._id}>
        <div className="cmp-event-head"><EventIcon kind={ev.kind}/><strong>{ev.title}</strong><small>#{ev.seq}</small></div>
        {ev.detail && <details><summary>Details</summary><pre>{ev.detail}</pre></details>}
      </div>))}
      {tab === "eval" && (!evalData ? <p className="cmp-empty">Independent checks appear after verification.</p> : <>
        <p className="cmp-eval-summary">{evalData.summary} <small>{evalData.evaluatorVersion}</small></p>
        {evalData.checks.map(chk=><div className="cmp-event-row" key={chk.id}>
          <div className="cmp-event-head">{chk.passed?<CheckCircle2 size={14} color="#168150"/>:<XCircle size={14} color="#c53a3a"/>}<strong>{chk.name}</strong><small>{chk.category}</small></div>
          {chk.detail && <details><summary>Details</summary><pre>{chk.detail}</pre></details>}
        </div>)}</>)}
      {tab === "diff" && (!run || !run.changedFiles.length ? <p className="cmp-empty">No modified files recorded yet.</p> : <>
        <ul className="cmp-file-list">{run.changedFiles.map(file=><li key={file}>{file}</li>)}</ul>
        {run.diffPreview && <pre className="code-block mono">{run.diffPreview}</pre>}
      </>)}
    </div>
  </section>;
}
