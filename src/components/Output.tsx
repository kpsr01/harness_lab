"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { applyPreviewCsp } from "@/lib/security/preview-csp";
import { buildLivePreviewSrcDoc } from "@/lib/preview/render-html";
import type { RunDoc } from "./RunView";

interface Snapshot { taskSlug?: string; files?: Record<string, string>; unifiedDiff?: string }
interface Measure { width: number; horizontalOverflow: boolean; confirmOverflow: boolean; traceClipped: boolean }
type Size = "phone" | "desktop";

function snapshot(run: RunDoc | null): Snapshot {
  try { return JSON.parse(run?.uiSnapshotJson ?? "{}") as Snapshot; } catch { return {}; }
}

function Frame({ html, size, title }: { html: string; size: Size; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [width, height] = size === "phone" ? [390, 720] : [1280, 860];
  const scale = available ? Math.min(1, available / width) : 0;
  return <div className="frame" ref={box}>
    <div style={{ width: width * scale, height: height * scale }}>
      <iframe title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={applyPreviewCsp(html)} style={{ width, height, transform: `scale(${scale || 1})` }} />
    </div>
  </div>;
}

function Code({ run }: { run: RunDoc | null }) {
  const snap = snapshot(run);
  const recorded = (snap.unifiedDiff || run?.diffPreview || "").trim();
  const text = recorded && recorded !== "(no file changes detected)" ? recorded : "";
  if (!text) return <p className="empty">This agent didn’t change any files.</p>;
  return <pre className="code" tabIndex={0}>{text.split("\n").slice(0, 400).map((line, index) => {
    const kind = /^(\+\+\+|---)/.test(line) ? "file" : line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : undefined;
    return <span key={index} className={kind}>{line || " "}{"\n"}</span>;
  })}</pre>;
}

/** Layout faults both agents had to find in the simulated checkout. */
function CheckoutFindings({ runs }: { runs: Array<RunDoc | null> }) {
  const found = [360, 768, 1280].map(width => {
    for (const run of runs) {
      if (!run?.evaluation?.checks.some(check => check.id === `report-${width}` && check.passed)) continue;
      try {
        const rows = (JSON.parse(snapshot(run).files?.["report.json"] ?? "{}") as { runs?: Measure[] }).runs;
        const row = rows?.find(item => item.width === width);
        if (row) return row;
      } catch { /* the report wasn't valid JSON */ }
    }
    return null;
  });
  if (!found.some(Boolean)) return null;
  return <div className="devices"><h3>What the checkout test found</h3><ul>{found.map((row, index) => {
    const faults = row ? [row.horizontalOverflow && "the page scrolls sideways", row.confirmOverflow && "the pay button is cut off", row.traceClipped && "the receipt number is cut off"].filter(Boolean) : [];
    return <li key={index}><i className={`device device-${index}`} aria-hidden="true" /><strong>{["Phone", "Tablet", "Desktop"][index]}</strong><span>{!row ? "Not measured" : faults.length ? faults.join(", and ").replace(/^./, letter => letter.toUpperCase()) : "No problems"}</span></li>;
  })}</ul></div>;
}

export function Output({ taskSlug, baseline, challenger, titles }: { taskSlug: string; baseline: RunDoc | null; challenger: RunDoc | null; titles: [string, string] }) {
  const pages = useMemo(() => [baseline, challenger].map(run => {
    const snap = snapshot(run);
    return snap.files ? buildLivePreviewSrcDoc(snap.taskSlug ?? taskSlug, snap.files) : null;
  }), [baseline, challenger, taskSlug]);
  const checkout = taskSlug === "checkout-release-audit";
  const visual = !checkout && pages.some(Boolean);
  const [view, setView] = useState<Size | "code">("desktop");
  useEffect(() => { if (window.innerWidth < 720) setView("phone"); }, []);
  const shown = visual ? view : "code";
  return <div className="output">
    {checkout && <CheckoutFindings runs={[baseline, challenger]} />}
    {visual && <div className="switch" role="group" aria-label="How to show the result">
      {(["desktop", "phone", "code"] as const).map(id => <button key={id} type="button" aria-pressed={shown === id} onClick={() => setView(id)}>{id === "code" ? "Code changes" : id === "phone" ? "Phone" : "Desktop"}</button>)}
    </div>}
    <div className="pair">{[baseline, challenger].map((run, index) => <div key={index}>
      <h3 className={index ? "is-b" : ""}>{titles[index]}</h3>
      {shown === "code" ? <Code run={run} /> : pages[index] ? <Frame html={pages[index]!} size={shown} title={`Page built by: ${titles[index]}`} /> : <p className="empty">No page yet.</p>}
    </div>)}</div>
  </div>;
}
