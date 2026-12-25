"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Code2,
  Eye,
  ExternalLink,
  FileCode2,
  GitCompare,
  Terminal,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import type { LiveEventDoc, LiveRunDoc } from "@/components/RunLane";
import { applyPreviewCsp } from "@/lib/security/preview-csp";
import { buildLivePreviewSrcDoc } from "@/lib/preview/render-html";
import { buildUnifiedDiff } from "@/lib/diff/unified-diff";

interface UiSnapshotPayload {
  taskSlug?: string;
  updatedAt?: number;
  files?: Record<string, string>;
  changedFiles?: string[];
  unifiedDiff?: string;
}

type ViewMode = "ui" | "diff" | "files" | "sandbox";
type PreviewViewport = "fit" | "phone" | "desktop";
const VISUAL_TASKS = new Set(["react-kanban-bugfix","responsive-incident-dashboard","frontend-forge-build","clinic-accessibility-repair"]);
export function isVisualTask(slug:string){return VISUAL_TASKS.has(slug);}

function RenderedViewport({srcDoc,role,viewport}:{srcDoc:string;role:string;viewport:PreviewViewport}){
  const container=useRef<HTMLDivElement>(null);
  const [availableWidth,setAvailableWidth]=useState(0);
  useEffect(()=>{
    const el=container.current;
    if(!el)return;
    const update=()=>setAvailableWidth(el.clientWidth);
    update();
    const observer=new ResizeObserver(update);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[]);
  const width=viewport==="phone"?390:viewport==="desktop"?1280:0;
  const height=viewport==="phone"?844:800;
  const scale=width>0&&availableWidth?Math.min(1,availableWidth/width):1;
  return <div className="cmp-rendered-viewport" ref={container}>
    {viewport==="fit"?<iframe title={`${role}-ui-preview`} sandbox="allow-scripts" srcDoc={applyPreviewCsp(srcDoc)} referrerPolicy="no-referrer" style={{width:"100%",height:410,border:"none",background:"white",display:"block"}}/>:
      <div className="cmp-viewport-size" style={{width:width*scale,height:height*scale,maxWidth:"100%"}}>
        <iframe title={`${role}-ui-preview`} sandbox="allow-scripts" srcDoc={applyPreviewCsp(srcDoc)} referrerPolicy="no-referrer" style={{width,height,border:"none",background:"white",display:"block",transform:`scale(${scale})`,transformOrigin:"top left"}}/>
      </div>}
  </div>;
}


function parseSnapshot(json?: string): UiSnapshotPayload | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as UiSnapshotPayload;
  } catch {
    return null;
  }
}

interface UiFeatureDelta {
  label: string;
  h1Ok: boolean;
  h2Ok: boolean;
  h1Note: string;
  h2Note: string;
}

function inspectKanbanLiveDeltas(
  h1Snap: UiSnapshotPayload | null,
  h2Snap: UiSnapshotPayload | null,
): UiFeatureDelta[] {
  const h1Css = h1Snap?.files?.["styles.css"] ?? "";
  const h2Css = h2Snap?.files?.["styles.css"] ?? "";
  const h1Js = h1Snap?.files?.["board.mjs"] ?? "";
  const h2Js = h2Snap?.files?.["board.mjs"] ?? "";
  if (!h1Css && !h2Css && !h1Js && !h2Js) return [];

  const noClip = (css: string) =>
    Boolean(css) && !/\.filter-pill\s*\{[^}]*max-width\s*:\s*48px/i.test(css);
  const hasActiveBg = (css: string) => {
    const match = css.match(/\.filter-pill\.active\s*\{([^}]*)\}/i);
    if (!match) return false;
    const bgMatch = match[1].match(/background(?:-color)?\s*:\s*([^;]+)/i);
    const val = bgMatch?.[1]?.trim().toLowerCase() ?? "";
    return Boolean(val && val !== "transparent" && val !== "none" && val !== "inherit");
  };
  const allowsBackwardMove = (js: string) =>
    Boolean(js) &&
    !/column\s*===\s*["']done["']\s*&&\s*targetColumn\s*===\s*["']todo["']/.test(js);
  const excludesArchivedCounts = (js: string) => {
    const idx = js.indexOf("getColumnCounts");
    if (idx === -1) return false;
    return /archived/.test(js.slice(idx));
  };

  return [
    {
      label: "Filter pill width",
      h1Ok: noClip(h1Css),
      h2Ok: noClip(h2Css),
      h1Note: noClip(h1Css) ? "Full label" : "Clipped (48px)",
      h2Note: noClip(h2Css) ? "Full label" : "Clipped (48px)",
    },
    {
      label: "Active pill highlight",
      h1Ok: hasActiveBg(h1Css),
      h2Ok: hasActiveBg(h2Css),
      h1Note: hasActiveBg(h1Css) ? "High contrast" : "Transparent",
      h2Note: hasActiveBg(h2Css) ? "High contrast" : "Transparent",
    },
    {
      label: "Done → Todo action",
      h1Ok: allowsBackwardMove(h1Js),
      h2Ok: allowsBackwardMove(h2Js),
      h1Note: allowsBackwardMove(h1Js) ? "Working" : "Blocked",
      h2Note: allowsBackwardMove(h2Js) ? "Working" : "Blocked",
    },
    {
      label: "Archived count",
      h1Ok: excludesArchivedCounts(h1Js),
      h2Ok: excludesArchivedCounts(h2Js),
      h1Note: excludesArchivedCounts(h1Js) ? "Excluded" : "Leaking (+1)",
      h2Note: excludesArchivedCounts(h2Js) ? "Excluded" : "Leaking (+1)",
    },
  ];
}

function countDiffStats(diffText: string): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of diffText.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) removed += 1;
  }
  return { added, removed };
}

function UnifiedDiffView({ diffText, emptyText }: { diffText: string; emptyText: string }) {
  const trimmed = diffText.trim();
  if (!trimmed) {
    return <div className="sandbox-empty">{emptyText}</div>;
  }
  const lines = trimmed.split("\n").slice(0, 260);
  return (
    <div className="diff-viewer mono">
      {lines.map((line, i) => {
        let cls = "diff-line";
        if (line.startsWith("+++") || line.startsWith("---")) {
          cls += " diff-file";
        } else if (line.startsWith("@@")) {
          cls += " diff-hunk";
        } else if (line.startsWith("+")) {
          cls += " diff-add";
        } else if (line.startsWith("-")) {
          cls += " diff-del";
        }
        return (
          <div key={i} className={cls}>
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}

function SandboxFilesView({
  files,
  changedFiles,
  status,
}: {
  files: Record<string, string>;
  changedFiles: string[];
  status?: string;
}) {
  const fileNames = Object.keys(files);
  const [selectedFile, setSelectedFile] = useState<string>("");
  const activeFile =
    selectedFile && files[selectedFile] !== undefined
      ? selectedFile
      : changedFiles.find((f) => files[f] !== undefined) ?? fileNames[0] ?? "";

  if (fileNames.length === 0) {
    return (
      <div className="sandbox-empty">
        {status === "running" || status === "provisioning"
          ? "Provisioning sandbox and reading workspace files..."
          : "No workspace files captured for this run yet."}
      </div>
    );
  }

  const content = files[activeFile] ?? "";
  const lines = content.split("\n").slice(0, 240);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div className="sandbox-file-tabs">
        {fileNames.map((name) => {
          const isModified = changedFiles.includes(name);
          return (
            <button
              key={name}
              type="button"
              className={`sandbox-file-tab mono ${activeFile === name ? "active" : ""}`}
              onClick={() => setSelectedFile(name)}
            >
              <FileCode2 size={11} />
              <span>{name}</span>
              {isModified && <span className="file-dot" title="Modified in sandbox" />}
            </button>
          );
        })}
      </div>
      <div className="sandbox-code-viewer mono">
        {lines.map((line, idx) => (
          <div key={idx} className="code-line">
            <span className="code-ln">{idx + 1}</span>
            <span className="code-txt">{line || " "}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SandboxOutputView({
  run,
  events,
}: {
  run: LiveRunDoc | null;
  events: LiveEventDoc[];
}) {
  const sandboxEvents = useMemo(
    () =>
      events.filter(
        (e) =>
          e.kind === "terminal" ||
          e.kind === "file_change" ||
          e.kind === "docs" ||
          e.kind === "memory" ||
          e.kind === "browser" ||
          e.kind === "eval" ||
          e.kind === "error",
      ),
    [events],
  );

  if (!run && sandboxEvents.length === 0) {
    return <div className="sandbox-empty">Waiting for sandbox activity...</div>;
  }

  return (
    <div className="sandbox-output-list">
      <div className="sandbox-meta-strip mono">
        <span>backend: {run?.sandboxBackend ?? "—"}</span>
        <span>id: {run?.sandboxId ? run.sandboxId.slice(0, 18) : "provisioning"}</span>
        <span>changed: {run?.changedFiles?.length ?? 0} file(s)</span>
      </div>
      {sandboxEvents.length === 0 ? (
        <div className="sandbox-empty">
          {run?.status === "running" || run?.status === "provisioning"
            ? "Sandbox online — waiting for first command or file edit..."
            : "No terminal or file events recorded in this sandbox."}
        </div>
      ) : (
        sandboxEvents.slice(-14).map((ev) => (
          <div key={ev._id} className="sandbox-log-row">
            <div className="sandbox-log-head">
              <span className="mono" style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                {ev.title}
              </span>
              <span className="badge mono" style={{ fontSize: 10 }}>
                {ev.kind}
              </span>
            </div>
            {ev.detail && (
              <pre className="sandbox-log-detail mono">
                {ev.detail.length > 500 ? `${ev.detail.slice(0, 500)}…` : ev.detail}
              </pre>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function WorkspacePane({
  role,
  run,
  otherRun,
  events,
  taskSlug,
  viewMode, viewport,
}: {
  role: "baseline" | "challenger";
  run: LiveRunDoc | null;
  otherRun: LiveRunDoc | null;
  events: LiveEventDoc[];
  taskSlug: string;
  viewMode: ViewMode;
  viewport: PreviewViewport;
}) {
  const isChallenger = role === "challenger";
  const snap = useMemo(() => parseSnapshot(run?.uiSnapshotJson), [run?.uiSnapshotJson]);
  const otherSnap = useMemo(
    () => parseSnapshot(otherRun?.uiSnapshotJson),
    [otherRun?.uiSnapshotJson],
  );

  const files = useMemo(() => snap?.files ?? {}, [snap]);
  const changedFiles = useMemo(
    () =>
      run?.changedFiles && run.changedFiles.length > 0
        ? run.changedFiles
        : snap?.changedFiles ?? [],
    [run?.changedFiles, snap?.changedFiles],
  );

  const srcDoc = useMemo(
    () => buildLivePreviewSrcDoc(snap?.taskSlug ?? taskSlug, files),
    [snap?.taskSlug, taskSlug, files],
  );

  // Visual pulse when live UI snapshot refreshes mid-run
  const [justUpdated, setJustUpdated] = useState(false);
  const [revision, setRevision] = useState(0);
  const lastUpdatedRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const ts = snap?.updatedAt;
    if (!ts) return;
    if (lastUpdatedRef.current !== undefined && lastUpdatedRef.current !== ts) {
      setRevision((r) => r + 1);
      setJustUpdated(true);
      const timer = setTimeout(() => setJustUpdated(false), 1100);
      lastUpdatedRef.current = ts;
      return () => clearTimeout(timer);
    }
    lastUpdatedRef.current = ts;
  }, [snap?.updatedAt]);

  const rawDiff = useMemo(() => {
    const candidate = (snap?.unifiedDiff || run?.diffPreview || "").trim();
    if (candidate && candidate !== "(no file changes detected)") {
      return candidate;
    }
    if (otherSnap?.files && Object.keys(files).length > 0) {
      const blocks: string[] = [];
      for (const [name, content] of Object.entries(files)) {
        const otherContent = otherSnap.files[name];
        if (otherContent !== undefined && otherContent !== content) {
          blocks.push(
            buildUnifiedDiff(
              isChallenger ? `h1/${name}` : `h2/${name}`,
              otherContent,
              content,
              3,
            ),
          );
        }
      }
      if (blocks.length > 0) return blocks.join("\n\n");
    }
    return "";
  }, [snap?.unifiedDiff, run?.diffPreview, otherSnap?.files, files, isChallenger]);

  const diffStats = useMemo(() => countDiffStats(rawDiff), [rawDiff]);
  const isActive =
    run?.status === "running" ||
    run?.status === "provisioning" ||
    run?.status === "grading";

  const latestEvent = events.length > 0 ? events[events.length - 1] : null;
  const popoutHref = run?.previewUrl && srcDoc && /^(https?:\/\/|\/api\/preview\/)/i.test(run.previewUrl) ? run.previewUrl : null;

  return (
    <div
      className={`lane-card ${isChallenger ? "challenger" : ""} ${justUpdated ? "live-flash" : ""}`}
      style={{ minHeight: 460 }}
    >
      <div className="lane-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span className={isChallenger ? "badge badge-cyan" : "badge"}>
            {isChallenger ? "HARNESS 2" : "HARNESS 1"}
          </span>
          {justUpdated && (
            <span className="badge badge-emerald mono" style={{ fontSize: 10 }}>
              LIVE UPDATE
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
          {(diffStats.added > 0 || diffStats.removed > 0) && (
            <span className="badge mono" style={{ gap: 4 }}>
              <span style={{ color: "#34d399" }}>+{diffStats.added}</span>
              <span style={{ color: "#fb7185" }}>-{diffStats.removed}</span>
            </span>
          )}
          {run?.evaluation && (
            <span
              className={
                run.evaluation.passed
                  ? "badge badge-emerald mono"
                  : "badge badge-rose mono"
              }
            >
              {run.evaluation.passedChecks}/{run.evaluation.totalChecks}
            </span>
          )}
          <span className={`badge mono ${isActive ? "badge-cyan" : ""}`}>
            {isActive && <span className="live-dot-sm" />}
            {run?.status ?? "idle"}
          </span>
          {popoutHref && (
            <a
              href={popoutHref}
              target="_blank"
              rel="noreferrer"
              className="btn-icon-link"
              title="Open live rendered UI in new tab"
            >
              <ExternalLink size={12} />
            </a>
          )}
        </div>
      </div>

      {/* Live agent action ticker right above the live UI while running */}
      {isActive && (
        <div className="live-activity-bar mono">
          <span className="live-pill">
            <span className="live-dot-sm" /> LIVE
          </span>
          <span className="live-activity-text">
            {latestEvent
              ? latestEvent.title
              : run?.status === "provisioning"
                ? "Booting isolated sandbox..."
                : "Running agent..."}
          </span>
          {revision > 0 && (
            <span className="live-rev-badge">rev {revision}</span>
          )}
        </div>
      )}

      {/* Body based on active viewMode */}
      {viewMode === "ui" ? (
        srcDoc ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <RenderedViewport srcDoc={srcDoc} role={role} viewport={viewport}/>
            <div className="sandbox-footer-bar">
              <span>
                {changedFiles.length > 0
                  ? `Live edit: ${changedFiles.join(", ")}`
                  : isActive
                    ? "Rendering starter UI — updates automatically on every agent file write"
                    : "Interactive live preview — click controls to test behavior"}
              </span>
              <span className="mono">
                {snap?.updatedAt ? new Date(snap.updatedAt).toLocaleTimeString() : ""}
              </span>
            </div>
          </div>
        ) : (
          <div className="sandbox-empty">
            {isActive
              ? "Waiting for agent to write HTML/UI files — live rendered preview will appear here automatically."
              : "No HTML UI file was produced in this sandbox."}
          </div>
        )
      ) : viewMode === "diff" ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <UnifiedDiffView
            diffText={rawDiff}
            emptyText={
              isActive
                ? "Waiting for agent to modify sandbox files — live diff will appear as soon as edits are written."
                : "No file changes written in this sandbox."
            }
          />
          <div className="sandbox-footer-bar">
            <span>
              {changedFiles.length > 0
                ? `Modified files: ${changedFiles.join(", ")}`
                : "Workspace clean vs starting snapshot"}
            </span>
            <span className="mono">
              {snap?.updatedAt ? new Date(snap.updatedAt).toLocaleTimeString() : ""}
            </span>
          </div>
        </div>
      ) : viewMode === "files" ? (
        <SandboxFilesView
          files={files}
          changedFiles={changedFiles}
          status={run?.status}
        />
      ) : (
        <SandboxOutputView run={run} events={events} />
      )}
    </div>
  );
}

export function SideBySideUiPreview({
  taskSlug,
  baselineRun,
  challengerRun,
  baselineEvents = [],
  challengerEvents = [],
}: {
  taskSlug: string;
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
  baselineEvents?: LiveEventDoc[];
  challengerEvents?: LiveEventDoc[];
}) {
  const baseSnap = useMemo(
    () => parseSnapshot(baselineRun?.uiSnapshotJson),
    [baselineRun?.uiSnapshotJson],
  );
  const chalSnap = useMemo(
    () => parseSnapshot(challengerRun?.uiSnapshotJson),
    [challengerRun?.uiSnapshotJson],
  );

  const hasRenderableUi = useMemo(() => {
    // Seeded HTML tasks use the same renderer as custom tasks. A known visual
    // task should show the waiting pane even before its first snapshot arrives.
    if (isVisualTask(taskSlug)) return true;
    const hasHtml = (files?: Record<string, string>) => Boolean(files &&
      Object.entries(files).some(([name,body])=>/\.html?$/i.test(name)&&body.trim().length>0));
    return hasHtml(baseSnap?.files)||hasHtml(chalSnap?.files);
  }, [taskSlug, baseSnap, chalSnap]);

  const hasSubstantiveDiff = useMemo(() => {
    const bDiff = (baseSnap?.unifiedDiff || baselineRun?.diffPreview || "").trim();
    const cDiff = (chalSnap?.unifiedDiff || challengerRun?.diffPreview || "").trim();
    const bStats = countDiffStats(bDiff);
    const cStats = countDiffStats(cDiff);
    return bStats.added + bStats.removed + cStats.added + cStats.removed > 0;
  }, [baseSnap, chalSnap, baselineRun?.diffPreview, challengerRun?.diffPreview]);

  const hasCapturedFiles = useMemo(
    () =>
      Object.keys(baseSnap?.files ?? {}).length > 0 ||
      Object.keys(chalSnap?.files ?? {}).length > 0,
    [baseSnap, chalSnap],
  );

  const [manualView, setManualView] = useState<ViewMode | null>(null);
  const [viewport,setViewport]=useState<PreviewViewport>("fit");

  const defaultNonUiView: ViewMode = hasSubstantiveDiff
    ? "diff"
    : hasCapturedFiles
      ? "files"
      : "sandbox";

  const effectiveView: ViewMode = useMemo(() => {
    if (manualView) {
      if (manualView === "ui" && !hasRenderableUi) {
        return defaultNonUiView;
      }
      return manualView;
    }
    if (hasRenderableUi) return "ui";
    return defaultNonUiView;
  }, [manualView, hasRenderableUi, defaultNonUiView, taskSlug]);

  const kanbanDeltas = useMemo(
    () =>
      taskSlug === "react-kanban-bugfix"
        ? inspectKanbanLiveDeltas(baseSnap, chalSnap)
        : [],
    [taskSlug, baseSnap, chalSnap],
  );

  const crossHarnessDiff = useMemo(() => {
    if (!baseSnap?.files || !chalSnap?.files) return null;
    const allNames = Array.from(
      new Set([...Object.keys(baseSnap.files), ...Object.keys(chalSnap.files)]),
    );
    let diffFileCount = 0;
    let added = 0;
    let removed = 0;
    for (const name of allNames) {
      const a = baseSnap.files[name] ?? "";
      const b = chalSnap.files[name] ?? "";
      if (a !== b) {
        diffFileCount += 1;
        const stats = countDiffStats(buildUnifiedDiff(name, a, b, 1));
        added += stats.added;
        removed += stats.removed;
      }
    }
    return { diffFileCount, added, removed };
  }, [baseSnap, chalSnap]);

  const isEitherRunning =
    baselineRun?.status === "running" ||
    baselineRun?.status === "provisioning" ||
    challengerRun?.status === "running" ||
    challengerRun?.status === "provisioning" || baselineRun?.status === "grading" || challengerRun?.status === "grading";

  const workspace = (
    <section className="cmp-sandbox">
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 0,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {hasRenderableUi ? (
            <Eye size={16} color="var(--text-primary)" />
          ) : (
            <Code2 size={16} color="var(--text-primary)" />
          )}
          <h2 style={{ margin: 0, fontSize: 15 }}>
            {hasRenderableUi
              ? "Live preview"
              : "Captured workspace"}
          </h2>
          <span className={`badge ${isEitherRunning ? "badge-emerald" : ""}`}>
            {isEitherRunning
              ? "Streaming live"
              : hasRenderableUi
                ? "Interactive UI"
                : "Captured workspace snapshot"}
          </span>
          {crossHarnessDiff && crossHarnessDiff.diffFileCount > 0 && (
            <span className="badge badge-cyan mono">
              H1 ≠ H2 · {crossHarnessDiff.diffFileCount} file(s) diverge (+
              {crossHarnessDiff.added}/-{crossHarnessDiff.removed} lines)
            </span>
          )}
        </div>

        <div className="cmp-sandbox-tabs">
          {hasRenderableUi && (
            <button
              type="button"
              className={`segmented-btn ${effectiveView === "ui" ? "active" : ""}`}
              onClick={() => setManualView("ui")}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            >
              <Eye size={12} /> Live UI
            </button>
          )}
          <button
            type="button"
            className={`segmented-btn ${effectiveView === "diff" ? "active" : ""}`}
            onClick={() => setManualView("diff")}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <GitCompare size={12} /> Code Diff
          </button>
          <button
            type="button"
            className={`segmented-btn ${effectiveView === "files" ? "active" : ""}`}
            onClick={() => setManualView("files")}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <FileCode2 size={12} /> Sandbox Files
          </button>
          <button
            type="button"
            className={`segmented-btn ${effectiveView === "sandbox" ? "active" : ""}`}
            onClick={() => setManualView("sandbox")}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
          >
            <Terminal size={12} /> Sandbox Output
          </button>
        </div>
      </div>

      {/* Live UI Behavior & Visual Diff Strip (computed directly from real sandbox files) */}
      {hasRenderableUi && kanbanDeltas.length > 0 && effectiveView === "ui" && (
        <details className="cmp-source-heuristics"><summary>Source heuristics (not browser-verified)</summary><div className="ui-delta-strip" aria-label="Source heuristics only, not verified browser checks">
          <div className="source-heuristic-label">Source heuristics only · verify behavior in the preview or grader.</div>
          {kanbanDeltas.map((d) => {
            const differs = d.h1Ok !== d.h2Ok;
            return (
              <div
                key={d.label}
                className={`ui-delta-item ${differs ? "differs" : ""}`}
              >
                <span className="ui-delta-label">{d.label}</span>
                <div className="ui-delta-pair mono">
                  <span className={d.h1Ok ? "ok" : "bad"}>
                    {d.h1Ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                    H1: {d.h1Note}
                  </span>
                  <span style={{ color: "var(--text-muted)" }}>vs</span>
                  <span className={d.h2Ok ? "ok" : "bad"}>
                    {d.h2Ok ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                    H2: {d.h2Note}
                  </span>
                </div>
              </div>
            );
          })}
        </div></details>
      )}

      {effectiveView==="ui"&&<div className="cmp-viewport-controls" role="group" aria-label="Both preview viewport sizes">
        <span>Viewport</span>{(["fit","phone","desktop"] as const).map(size=><button key={size} type="button" aria-pressed={viewport===size} onClick={()=>setViewport(size)}>{size==="fit"?"Fit":size==="phone"?"Phone · 390":"Desktop · 1280"}</button>)}
      </div>}
      <div className="arena-grid">
        <WorkspacePane
          role="baseline"
          run={baselineRun}
          otherRun={challengerRun}
          events={baselineEvents}
          taskSlug={taskSlug}
          viewMode={effectiveView} viewport={viewport}
        />
        <WorkspacePane
          role="challenger"
          run={challengerRun}
          otherRun={baselineRun}
          events={challengerEvents}
          taskSlug={taskSlug}
          viewMode={effectiveView} viewport={viewport}
        />
      </div>
    </section>
  );
  return workspace;
}
