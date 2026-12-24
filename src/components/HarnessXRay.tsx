"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowRight, ChevronRight, Focus, GitBranch, Pause, Play, Radio, RotateCcw, ScanLine } from "lucide-react";
import type { LiveEventDoc, LiveRunDoc } from "./RunLane";
import {
  alignTraces, bucketTrace, categoryLabels, suggestNextTrial, traceVerdict,
  type LaneTrace, type TraceCategory, type TraceMark, type TraceRole, type TrialProposal,
} from "@/lib/analysis/trace-xray";
import type { ModuleId } from "@/lib/types/harness";
import { MODULE_REGISTRY } from "@/lib/modules/registry";
import "./harness-xray.css";

const categories: TraceCategory[] = ["setup", "work", "change", "docs", "browser", "memory", "verify", "error", "repeat"];
const labels: Record<TraceRole, string> = { baseline: "Baseline", challenger: "Challenger" };
const bucketCount = 48;

function seconds(ms: number | null): string {
  return ms == null ? "—" : (ms / 1000).toFixed(1) + "s";
}

function TraceLane({
  lane, duration, cursor, selectedId, onInspect,
}: {
  lane: LaneTrace; duration: number; cursor: number; selectedId: string | null;
  onInspect: (mark: TraceMark) => void;
}) {
  const buckets = useMemo(() => bucketTrace(lane.marks, duration, bucketCount), [lane, duration]);
  const seen = lane.marks.filter(mark => mark.offsetMs <= cursor).length;
  return (
    <div className={`xr-lane xr-${lane.role}`}>
      <div className="xr-lane-head">
        <span><b className="xr-arm-box">{lane.role === "baseline" ? "A" : "B"}</b> {labels[lane.role]}</span>
        <span>{seen}/{lane.marks.length} events</span>
      </div>
      <div className="xr-track" aria-label={labels[lane.role] + " event density"}>
        <div className="xr-buckets">
          {buckets.map((bucket, index) => {
            const last = bucket.marks.filter(mark => mark.category === bucket.category).at(-1) ?? bucket.marks.at(-1);
            const past = bucket.lastMs <= cursor;
            return last ? (
              <button type="button" key={index}
                className={`xr-bucket xr-cat-${bucket.category} ${past ? "xr-seen" : "xr-unseen"} ${bucket.marks.some(mark => mark.id === selectedId) ? "xr-selected" : ""}`}
                style={{ "--xr-fill": Math.min(100, 30 + bucket.marks.length * 15) + "%" } as React.CSSProperties}
                aria-label={`${labels[lane.role]} at ${seconds(last.offsetMs)}, ${bucket.marks.length} event(s): ${categoryLabels[last.category]}`}
                title={`${seconds(last.offsetMs)} · ${last.event.title}`}
                onClick={() => onInspect(last)}
              ><span /></button>
            ) : <span key={index} className="xr-bucket xr-empty" />;
          })}
        </div>
        <div className="xr-playhead" style={{ left: (duration > 0 ? cursor / duration * 100 : 0) + "%" }} aria-hidden="true" />
      </div>
    </div>
  );
}

function LaneStatistics({ lane, run, legacyReplay }: { lane: LaneTrace; run: LiveRunDoc | null; legacyReplay: boolean }) {
  return <div className={`xr-stat-lane xr-${lane.role}`}>
    <div className="xr-stat-header">
      <span>{labels[lane.role]}</span>
      <span>{run?.status ?? "awaiting trace"}</span>
    </div>
    <div className="xr-stats">
      <div><b>{lane.evidenceCount}</b><small>Partner responses</small></div>
      <div><b>{lane.errorCount}</b><small>Error events</small></div>
      <div><b>{lane.repeatedCalls}</b><small>Repeat signals</small></div>
      <div><b>{seconds(lane.firstChangeMs)}</b><small>First file change</small></div>
      <div><b>{!legacyReplay && run?.metrics.estimatedCostUsd != null ? "$" + run.metrics.estimatedCostUsd.toFixed(4) : "—"}</b><small>Est. model cost</small></div>
    </div>
  </div>;
}

function EventEvidence({
  lane, cursor, selectedId, onInspect,
}: { lane: LaneTrace; cursor: number; selectedId: string | null; onInspect: (mark: TraceMark) => void }) {
  const visible = lane.marks.filter(mark => mark.offsetMs <= cursor).slice(-4).reverse();
  return <div className={`xr-evidence-column xr-${lane.role}`}>
    <p className="xr-label">{labels[lane.role]} · captured events</p>
    {visible.length === 0 && <p className="xr-empty-copy">No recorded event at this point.</p>}
    {visible.map(mark => <button type="button" key={mark.id} className={`xr-event-row ${selectedId === mark.id ? "xr-event-active" : ""}`} onClick={() => onInspect(mark)}>
      <span className={`xr-dot xr-cat-${mark.category}`} />
      <span className="xr-event-title">{mark.event.title}</span>
      <span className="xr-event-time">{seconds(mark.offsetMs)}</span>
      <ChevronRight size={13} />
    </button>)}
  </div>;
}

export function HarnessXRay({
  baselineEvents, challengerEvents, baselineRun, challengerRun, runMode = "live", active = false,
  availableModules, onPrepareTrial, onPromote, focusedEvidenceId, legacyReplay = false,
}: {
  baselineEvents: LiveEventDoc[];
  challengerEvents: LiveEventDoc[];
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
  runMode?: "live" | "replay";
  active?: boolean;
  availableModules?: ModuleId[];
  focusedEvidenceId?: string | null;
  legacyReplay?: boolean;
  onPrepareTrial?: (proposal: TrialProposal) => void;
  onPromote?: (role: TraceRole) => void;
}) {
  const trace = useMemo(() => alignTraces(baselineEvents, challengerEvents, baselineRun, challengerRun),
    [baselineEvents, challengerEvents, baselineRun, challengerRun]);
  const [scrubMs, setScrubMs] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const cursor = Math.max(0, Math.min(trace.durationMs, scrubMs ?? trace.durationMs));
  const highlighted = [...trace.baseline.marks, ...trace.challenger.marks].find(mark => mark.id === selectedId && mark.offsetMs <= cursor);
  const selected = highlighted ?? [...trace.baseline.marks, ...trace.challenger.marks]
    .filter(mark => mark.offsetMs <= cursor).sort((a, b) => b.offsetMs - a.offsetMs || b.event.seq - a.event.seq)[0];
  const hasEvents = trace.baseline.marks.length + trace.challenger.marks.length > 0;
  const verdict = traceVerdict(baselineRun, challengerRun);
  const proposal = !legacyReplay && !active ? suggestNextTrial(trace, baselineRun, challengerRun, availableModules) : null;
  const focusMark = focusedEvidenceId ? [...trace.baseline.marks, ...trace.challenger.marks].find(mark => mark.id === focusedEvidenceId) : undefined;
  const focusMarkTime = focusMark?.offsetMs;

  useEffect(() => {
    // Keep each experiment's playhead independent, even if it's opened from History.
    setScrubMs(null); setPlaying(false); setSelectedId(null);
  }, [baselineRun?._id, challengerRun?._id]);

  useEffect(() => {
    if (focusedEvidenceId && focusMarkTime !== undefined) {
      setPlaying(false);
      setSelectedId(focusedEvidenceId);
      setScrubMs(focusMarkTime);
    }
  }, [focusedEvidenceId, focusMarkTime]);

  useEffect(() => {
    if (!playing) return;
    const interval = window.setInterval(() => {
      setScrubMs(prev => Math.min(trace.durationMs, (prev ?? 0) + 400));
    }, 200);
    return () => window.clearInterval(interval);
  }, [playing, trace.durationMs]);

  useEffect(() => {
    if (playing && cursor >= trace.durationMs) setPlaying(false);
  }, [cursor, playing, trace.durationMs]);

  const inspect = (mark: TraceMark) => {
    setPlaying(false);
    setSelectedId(mark.id);
    setScrubMs(mark.offsetMs);
  };

  const play = () => {
    if (playing) { setPlaying(false); return; }
    setSelectedId(null);
    setScrubMs(cursor >= trace.durationMs ? 0 : cursor);
    setPlaying(true);
  };

  const followLatest = () => {
    setScrubMs(null); setPlaying(false); setSelectedId(null);
  };

  return (
    <section id="harness-xray" className="xr-shell" aria-label="Harness X-Ray">
      <header className="xr-header">
        <div className="xr-headline">
          <div className="xr-brand"><ScanLine size={19} strokeWidth={1.6} /></div>
          <div><p className="xr-label">Execution intelligence · 01</p><h2>Harness X-Ray</h2></div>
        </div>
        <div className="xr-mode"><span className={active ? "xr-live-dot" : ""} />
          {legacyReplay ? "Legacy illustration" : runMode === "replay" ? "Recorded run" : active ? "Live trace" : "Captured trace"}</div>
      </header>
      <p className="xr-description">{legacyReplay ? "Legacy illustrative data; this isn’t authenticated run evidence. Use a captured live comparison for conclusions." : "Same clock. Different mechanisms. Inspect the evidence behind each result and design the next controlled trial."}</p>

      <div className="xr-panel">
        <div className="xr-panel-head">
          <div><Activity size={15} /> <span>Time-aligned event density</span></div>
          <span className="xr-axis-note">{seconds(cursor)} / {seconds(trace.durationMs)}</span>
        </div>
        <div className="xr-time-ruler" aria-hidden="true">
          {[0, 0.25, 0.5, 0.75, 1].map(fraction => <span key={fraction}>{seconds(trace.durationMs * fraction)}</span>)}
        </div>
        <TraceLane lane={trace.baseline} duration={trace.durationMs} cursor={cursor} onInspect={inspect} selectedId={selectedId} />
        <TraceLane lane={trace.challenger} duration={trace.durationMs} cursor={cursor} onInspect={inspect} selectedId={selectedId} />
        {!hasEvents && <p className="xr-empty-copy">Events will appear here as the agents report their actual activity.</p>}
        <div className="xr-controls">
          <button type="button" className="xr-control-button" aria-label={playing ? "Pause trace playback" : "Play captured trace at 2x"} disabled={!hasEvents || trace.durationMs <= 0} onClick={play}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
          <input aria-label="Trace playback time" type="range" min={0} max={Math.max(1, trace.durationMs)} step={1} value={cursor}
            disabled={!hasEvents} onChange={event => { setPlaying(false); setSelectedId(null); setScrubMs(Number(event.target.value)); }} />
          <button type="button" className="xr-latest" disabled={!hasEvents} onClick={followLatest}>
            {active ? <Radio size={14} /> : <Focus size={14} />}{active ? scrubMs === null ? "Following live" : "Follow live" : "Latest"}
          </button>
        </div>
        <div className="xr-legend" aria-label="Timeline legend">{categories.map(category =>
          <span key={category}><i className={`xr-dot xr-cat-${category}`} />{categoryLabels[category]}</span>
        )}</div>
        <p className="xr-footnote">{legacyReplay ? "Illustrative legacy timestamps, not measured evidence." : runMode === "replay" ? "Historical event timestamps. No model calls during playback." : "Observed event timestamps on a shared origin."} Playhead reveals captured events, not historical app snapshots or reconstructed cost.</p>
      </div>

      <div className="xr-evidence-grid">
        <EventEvidence lane={trace.baseline} cursor={cursor} selectedId={selected?.id ?? null} onInspect={inspect} />
        <EventEvidence lane={trace.challenger} cursor={cursor} selectedId={selected?.id ?? null} onInspect={inspect} />
      </div>
      {selected && <div className="xr-inspector">
        <div className="xr-inspector-meta"><span className={`xr-dot xr-cat-${selected.category}`} /> {labels[selected.role]} · {seconds(selected.offsetMs)} · {categoryLabels[selected.category]} {!legacyReplay && selected.positiveEvidence && <span className="xr-proof">Response observed</span>}</div>
        <strong className="xr-inspector-title">{selected.event.title}</strong>
        <pre className="xr-inspector-detail">{selected.event.detail || "(No detail recorded)"}</pre>
      </div>}

      {!legacyReplay && <><div className="xr-stat-grid">
        <LaneStatistics lane={trace.baseline} run={baselineRun} legacyReplay={legacyReplay} />
        <LaneStatistics lane={trace.challenger} run={challengerRun} legacyReplay={legacyReplay} />
      </div>
      <p className="xr-footnote">Whole-run counts and latest/final model cost, not scrub-time estimates. Error events may include both a tool failure and its diagnostic; repetitions are signals, not proof of a loop. Partner responses do not establish causality.</p></>}

      {!active && !legacyReplay && <div className="xr-hypothesis">
        <div className="xr-hypothesis-head"><GitBranch size={19} /><div><p className="xr-label">Hypothesis engine · 02</p><h3>{proposal?.title ?? "Design the next experiment"}</h3></div></div>
        {proposal ? <>
          <div className="xr-trial-setup">
            <span>{labels[proposal.sourceRole]} (unchanged)</span> <ArrowRight size={15} /> <span className="xr-trial-change">{proposal.operation === "enable" ? "+" : "−"} {MODULE_REGISTRY[proposal.moduleId]?.shortLabel ?? proposal.moduleId}</span>
          </div>
          <dl><dt>Observed</dt><dd>{proposal.evidence}</dd><dt>Hypothesis</dt><dd>{proposal.hypothesis}</dd></dl>
          <p className="xr-footnote">{proposal.caveat}</p>
          {onPrepareTrial && <button type="button" className="xr-action" onClick={() => onPrepareTrial(proposal)}>Prepare one-variable trial <ArrowRight size={15} /></button>}
        </> : <p className="xr-description">No grounded single-module recommendation from these completed comparable traces. Collect more evidence or run a controlled ablation.</p>}
        <div className="xr-verdict">
          <div><strong>{verdict.label}</strong><p>{verdict.description}</p></div>
          {onPromote && verdict.winner && <button type="button" className="xr-reuse" onClick={() => onPromote(verdict.winner!)}><RotateCcw size={15} /> Reuse {labels[verdict.winner].toLowerCase()}</button>}
        </div>
      </div>}
    </section>
  );
}
