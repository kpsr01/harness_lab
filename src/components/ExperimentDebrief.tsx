"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Beaker, ChevronRight, CircleAlert, Clock3, Fingerprint, ScanLine, Sparkles, Workflow } from "lucide-react";
import { buildComparisonDebrief, validateAiDebrief, type AiDebrief, type DebriefState, type Observation } from "@/lib/analysis/comparison-debrief";
import "./experiment-debrief.css";

interface Props {
  experimentId: string | null;
  readToken?: string;
  authenticated: boolean;
  state: DebriefState | null;
  onEvidence?: (id: string) => void;
}
type Status = "checking" | "available" | "pending" | "ready" | "unavailable" | "unconfigured";

const icons = {correctness: Fingerprint, duration: Clock3, cost: Beaker, calls: Workflow, errors: CircleAlert, doc: ScanLine, browser: ScanLine, memory: ScanLine};

function Finding({observation, interpretation, onEvidence}: {observation: Observation; interpretation?: string; onEvidence?: (id: string) => void}) {
  const Icon = icons[observation.id as keyof typeof icons] ?? ScanLine;
  return <article className={`debrief-finding debrief-${observation.tone}`}>
    <div className="debrief-finding-head"><Icon size={16} aria-hidden="true"/><h3>{observation.title}</h3></div>
    <p className="debrief-fact">{observation.fact}</p>
    {interpretation && <p className="debrief-interpretation"><Sparkles size={12} aria-hidden="true"/> {interpretation}</p>}
    {!!observation.evidence.length && <div className="debrief-evidence">
      {observation.evidence.map(e => onEvidence ?
        <button key={e.id} type="button" onClick={() => onEvidence(e.id)} title={`Inspect ${e.role} event ${e.seq}`}>{e.role === "baseline" ? "A" : "B"} · #{e.seq} <ChevronRight size={10}/></button> :
        <span key={e.id}>{e.role === "baseline" ? "A" : "B"} · #{e.seq}</span>)}
    </div>}
  </article>;
}

export function ExperimentDebrief({experimentId, readToken, authenticated, state, onEvidence}: Props) {
  const report = useMemo(() => state ? buildComparisonDebrief(state) : null, [state]);
  const [status, setStatus] = useState<Status>("checking");
  const [analysis, setAnalysis] = useState<AiDebrief | null>(null);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  const generation = useRef(0);
  const finished = !!report;
  const reportRef = useRef(report);
  reportRef.current = report;

  const request = useCallback(async (mode: "cached" | "generate", signal?: AbortSignal) => {
    if (!experimentId) return;
    const epoch = generation.current;
    try {
      const res = await fetch(`/api/experiments/${encodeURIComponent(experimentId)}/debrief`, {
        method: "POST", headers: {"content-type": "application/json"},
        body: JSON.stringify({mode, ...(readToken ? {readToken} : {})}), signal,
      });
      const data = await res.json();
      if (!mounted.current || epoch !== generation.current || signal?.aborted) return;
      if (res.ok && data?.status === "ready" && reportRef.current) {
        const valid = validateAiDebrief(data.analysis, reportRef.current);
        if (valid) {setAnalysis(valid); setStatus("ready"); return;}
      }
      setAnalysis(null);
      setStatus(res.ok && ["available","pending","unavailable","unconfigured"].includes(data?.status) ? data.status : "unavailable");
    } catch {
      if (mounted.current && epoch === generation.current && !signal?.aborted) setStatus("unavailable");
    }
  }, [experimentId, readToken]);

  useEffect(() => {
    mounted.current = true; generation.current += 1; setAnalysis(null); setLoading(false); setStatus("checking");
    if (!finished || !experimentId) return;
    const controller = new AbortController();
    void request("cached", controller.signal);
    return () => { mounted.current = false; controller.abort(); };
  }, [experimentId, finished, request]);

  useEffect(() => {
    if (status !== "pending" || !finished) return;
    const interval = window.setInterval(() => void request("cached"), 2500);
    return () => window.clearInterval(interval);
  }, [finished, request, status]);

  const generate = async () => {
    if (!authenticated || status !== "available" || loading) return;
    setLoading(true); setStatus("pending");
    await request("generate");
    if (mounted.current) setLoading(false);
  };
  if (!report) return null;
  const prioritized = analysis?.observations.map(a => a.id) ?? ["correctness", "duration", "cost", "calls", "doc", "browser", "memory", "errors"];
  const ordered = [...report.observations].sort((a,b) => {
    const index = (id: string) => prioritized.indexOf(id) < 0 ? prioritized.length : prioritized.indexOf(id);
    return index(a.id) - index(b.id);
  });
  const next = report.nextTrials.find(t => t.id === analysis?.nextTrialId) ?? report.nextTrials[report.nextTrials.length > 1 ? 1 : 0];
  return <section className="debrief-shell" aria-label="Post-comparison debrief">
    <header className="debrief-header">
      <div className="debrief-title">
        <div className="debrief-orbit" aria-hidden="true"><Sparkles size={22}/></div>
        <div><p className="debrief-eyebrow">POST-RUN · DECISION BRIEF</p><h2>What did we learn?</h2></div>
      </div>
      <div className="debrief-badges">
        <span className={analysis ? "debrief-ai" : "debrief-source"}>{analysis ? "AI synthesis · Haiku · evidence-linked" : "Deterministic · measured evidence"}</span>
        {status === "available" && authenticated && <button className="debrief-generate" type="button" onClick={generate} disabled={loading}><Sparkles size={15}/> Generate AI debrief</button>}
        {(loading || status === "pending") && <span className="debrief-pending" role="status">Analyzing measured facts…</span>}
      </div>
    </header>
    <div className="debrief-lead">
      <strong>{report.headline}</strong>
      {analysis && <p>{analysis.headline}</p>}
    </div>
    <div className="debrief-grid">
      {ordered.map(o => <Finding key={o.id} observation={o} interpretation={analysis?.observations.find(a => a.id === o.id)?.interpretation} onEvidence={onEvidence}/>)}
    </div>
    <div className="debrief-next">
      <div><p className="debrief-eyebrow">NEXT CONTROLLED TRIAL</p><h3>{next.label}</h3><p>{next.detail}</p>{analysis && <p className="debrief-interpretation">{analysis.rationale}</p>}</div>
      <ArrowRight size={24} aria-hidden="true"/>
    </div>
    <p className="debrief-caveat"><CircleAlert size={14} aria-hidden="true"/> {report.caveat}</p>
    {analysis && <p className="debrief-note">AI synthesis is a separate post-run request, excluded from the race metrics. All numerical facts above are calculated from the captured comparison.</p>}
    {!analysis && <p className="debrief-note">{status === "available" ? authenticated ? "Optional: one Haiku request, up to 420 output tokens, billed separately from the race. Only measured aggregates and selected fact labels are sent; no raw prompts, code or tool output." : "Operator access is required for an optional paid narrative synthesis." : status === "unconfigured" ? "AI synthesis unavailable: no configured Anthropic provider. The measured report works without a model." : status === "unavailable" ? "AI synthesis unavailable or not returned. The measured report is unaffected." : "Measured facts are always available without a model."}</p>}
  </section>;
}
