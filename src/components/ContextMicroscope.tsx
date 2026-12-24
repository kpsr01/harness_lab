"use client";

import { useMemo, useState } from "react";
import { Layers3, ScanLine } from "lucide-react";
import {
  collectContextTurns, contextCategories, totalContextBytes,
  type ContextCategory, type ContextTurn,
} from "@/lib/analysis/context-microscope";
import type { LiveEventDoc } from "./RunLane";
import "./context-microscope.css";

const categories: Record<ContextCategory, string> = {
  system: "System instructions", tools: "Tool definitions", user: "User history",
  assistant: "Assistant history", toolResults: "Tool results", retrieval: "Retrieved docs / memory", other: "Other",
};
const number = (n: number | null | undefined) => n == null ? "—" : n.toLocaleString();
const bytes = (n: number) => n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KiB`;

function StackedContext({ turn, maximum, title }: { turn?: ContextTurn; maximum: number; title: string }) {
  if (!turn?.request) return <div className="cm-card"><h4>{title}</h4><p className="cm-empty">No request captured for this turn.</p></div>;
  const { request, usage, compaction } = turn;
  const total = totalContextBytes(request.bytes);
  return (
    <div className="cm-card">
      <div className="cm-card-head"><h4>{title}</h4><span>{request.messages} messages</span></div>
      <div className="cm-large">{bytes(total)} <small>local payload</small></div>
      <div className="cm-bar-track" role="img" aria-label={`${title}: ${bytes(total)} local serialized context`}>
        {contextCategories.map(category => (
          request.bytes[category] > 0 && <span className={`cm-segment cm-${category}`} key={category}
            title={`${categories[category]}: ${bytes(request.bytes[category])}`}
            style={{ width: `${100 * request.bytes[category] / maximum}%` }} />
        ))}
      </div>
      <div className="cm-categories">
        {contextCategories.map(category => <div key={category}><span><i className={`cm-swatch cm-${category}`} />{categories[category]}</span><b>{bytes(request.bytes[category])}</b></div>)}
      </div>
      <div className="cm-provider"><span>Provider token usage</span><small>{usage ? "adapter-reported" : "awaiting response"}</small></div>
      <div className="cm-token-grid">
        <div><b>{number(usage?.input)}</b><small>Uncached input</small></div>
        <div><b>{number(usage?.cacheRead)}</b><small>Cache read</small></div>
        <div><b>{number(usage?.cacheWrite)}</b><small>Cache write</small></div>
        <div><b>{number(usage?.output)}</b><small>Output</small></div>
        <div><b>{number(usage?.reasoning)}</b><small>Reasoning*</small></div>
      </div>
      {compaction && <div className="cm-compaction">
        <div><Layers3 size={15} /> <b>Transcript compaction</b></div>
        <span>{bytes(compaction.beforeBytes)} → {bytes(compaction.afterBytes)}</span>
        <small>{compaction.beforeMessages} → {compaction.afterMessages} messages · {compaction.beforeBytes > compaction.afterBytes ? `${((1 - compaction.afterBytes / compaction.beforeBytes) * 100).toFixed(0)}% smaller` : "no reduction"}</small>
      </div>}
    </div>
  );
}

export function ContextMicroscope({ baselineEvents, challengerEvents }: { baselineEvents: LiveEventDoc[]; challengerEvents: LiveEventDoc[] }) {
  const baseline = useMemo(() => collectContextTurns(baselineEvents), [baselineEvents]);
  const challenger = useMemo(() => collectContextTurns(challengerEvents), [challengerEvents]);
  const turnSet = [...new Set([...baseline, ...challenger].filter(x => x.request).map(x => x.turn))].sort((a,b) => a-b);
  const [selected, setSelected] = useState<number | null>(null);
  const turn = selected != null && turnSet.includes(selected) ? selected : turnSet.at(-1);
  const a = baseline.find(item => item.turn === turn);
  const b = challenger.find(item => item.turn === turn);
  const max = Math.max(1, ...[a,b].map(item => item?.request ? totalContextBytes(item.request.bytes) : 0));
  const maxAcross = Math.max(1, ...[...baseline, ...challenger].map(x => x.request ? totalContextBytes(x.request.bytes) : 0));
  if (!turnSet.length) return null;
  return <section className="cm-root" aria-label="Context microscope">
    <header className="cm-head">
      <div><div className="cm-eyebrow"><ScanLine size={15} /> UNDER THE HOOD · CONTEXT MICROSCOPE</div><h3>What each harness packs into context</h3><p>Compare the burden of each harness, turn by turn.</p></div>
      <label className="cm-select">Model request<select aria-label="Select context request turn" value={selected === null || !turnSet.includes(selected) ? "latest" : selected} onChange={e => setSelected(e.target.value === "latest" ? null : Number(e.target.value))}><option value="latest">Latest · {turn}</option>{turnSet.map(n => <option value={n} key={n}>Turn {n}</option>)}</select></label>
    </header>
    <div className="cm-timeline" aria-label="Context size over model turns">
      <div className="cm-timeline-label"><span>Context growth across turns</span><span><i className="cm-a-dot"/> A · Baseline <i className="cm-b-dot"/> B · Challenger</span></div>
      <div className="cm-turns">
        {turnSet.map(n => {
          const left = baseline.find(x => x.turn === n)?.request;
          const right = challenger.find(x => x.turn === n)?.request;
          const aSize = left ? totalContextBytes(left.bytes) : 0;
          const bSize = right ? totalContextBytes(right.bytes) : 0;
          return <button type="button" key={n} aria-pressed={turn === n} title={`Turn ${n} · A: ${left ? bytes(aSize) : "not captured"} · B: ${right ? bytes(bSize) : "not captured"}`} className={`cm-turn ${turn === n ? "cm-active" : ""}`} aria-label={`Inspect turn ${n}`} onClick={() => setSelected(n)}>
            <span className="cm-turn-bars"><i className="cm-bar-a" style={{ height: left ? `${Math.max(2, 100*aSize/maxAcross)}%` : 0 }}/><i className="cm-bar-b" style={{ height: right ? `${Math.max(2, 100*bSize/maxAcross)}%` : 0 }}/></span>
            <small>{n}</small>
          </button>;
        })}
      </div>
    </div>
    <div className="cm-paired">
      <StackedContext turn={a} maximum={max} title="A · Baseline" />
      <StackedContext turn={b} maximum={max} title="B · Challenger" />
    </div>
    <p className="cm-note">Stacked bars use the same byte scale. Sizes are local serialized UTF-8 fields, including message metadata; they are not wire bytes or token counts. Retrieved docs / memory includes identifiable retrieval tool results, not hidden state or failed retrievals. Token usage is the adapter’s reported count; *reasoning is included in output. Missing metrics are shown as —.</p>
  </section>;
}
