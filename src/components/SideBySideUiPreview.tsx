"use client";

import { useMemo } from "react";
import { CheckCircle2, Eye, XCircle } from "lucide-react";
import type { LiveRunDoc } from "@/components/RunLane";
import { buildKanbanPreviewSrcDoc } from "@/lib/preview/render-html";

interface UiSnapshotPayload {
  taskSlug?: string;
  updatedAt?: number;
  files?: Record<string, string>;
}

function parseSnapshot(json?: string): UiSnapshotPayload | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as UiSnapshotPayload;
  } catch {
    return null;
  }
}

function PreviewPane({
  role,
  run,
  taskSlug,
}: {
  role: "baseline" | "challenger";
  run: LiveRunDoc | null;
  taskSlug: string;
}) {
  const isChallenger = role === "challenger";
  const snap = useMemo(() => parseSnapshot(run?.uiSnapshotJson), [run?.uiSnapshotJson]);
  const boardJs = snap?.files?.["board.mjs"];
  const stylesCss = snap?.files?.["styles.css"];
  const customHtml = snap?.files?.["index.html"];

  const srcDoc = useMemo(() => {
    if (taskSlug === "react-kanban-bugfix" && boardJs && stylesCss !== undefined) {
      return buildKanbanPreviewSrcDoc(boardJs, stylesCss);
    }
    if (customHtml && customHtml.trim()) {
      return customHtml;
    }
    return null;
  }, [taskSlug, boardJs, stylesCss, customHtml]);

  const checks = run?.evaluation?.checks ?? [];

  return (
    <div
      className={`lane-card ${isChallenger ? "challenger" : ""}`}
      style={{ minHeight: 360 }}
    >
      <div className="lane-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className={isChallenger ? "badge badge-cyan" : "badge"}>
            {isChallenger ? "CHALLENGER UI" : "BASELINE UI"}
          </span>
          <strong style={{ fontSize: 13 }}>
            {run ? run.harnessName : isChallenger ? "Challenger" : "Baseline"}
          </strong>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {run?.evaluation && (
            <span
              className={
                run.evaluation.passed
                  ? "badge badge-emerald mono"
                  : "badge badge-rose mono"
              }
            >
              {run.evaluation.passedChecks}/{run.evaluation.totalChecks} verified
            </span>
          )}
          <span className="badge mono">{run?.status ?? "idle"}</span>
        </div>
      </div>

      {srcDoc ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          <iframe
            title={`${role}-ui-preview`}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            style={{
              width: "100%",
              height: 310,
              border: "none",
              background: "#070b12",
            }}
          />
          <div
            style={{
              padding: "6px 12px",
              borderTop: "1px solid var(--border-subtle)",
              fontSize: 11,
              color: "var(--text-muted)",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>Interactive preview: click filter pills or ⟲ Todo to test live behavior</span>
            <span className="mono">
              {snap?.updatedAt ? `updated ${new Date(snap.updatedAt).toLocaleTimeString()}` : ""}
            </span>
          </div>
        </div>
      ) : (
        <div style={{ padding: 14, flex: 1 }}>
          {checks.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {checks.map((c) => (
                <div
                  key={c.id}
                  className="event-row"
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    {c.passed ? (
                      <CheckCircle2 size={13} color="#10b981" />
                    ) : (
                      <XCircle size={13} color="#f43f5e" />
                    )}
                    {c.name}
                  </span>
                  <span className="badge">{c.category}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ padding: 36, textAlign: "center", color: "var(--text-muted)", fontSize: 12.5 }}>
              Launch a live race or recorded replay to compare rendered UI and interactive behavior side by side.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SideBySideUiPreview({
  taskSlug,
  baselineRun,
  challengerRun,
}: {
  taskSlug: string;
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
}) {
  return (
    <section className="panel-card" style={{ padding: 14 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Eye size={16} color="var(--accent-cyan)" />
          <h2 style={{ margin: 0, fontSize: 15 }}>Side-by-Side UI Comparison</h2>
          <span className="badge badge-cyan">Live sandbox snapshot</span>
        </div>
        <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          Rendered directly from each agent&apos;s isolated workspace files as they edit them
        </span>
      </div>

      <div className="arena-grid">
        <PreviewPane role="baseline" run={baselineRun} taskSlug={taskSlug} />
        <PreviewPane role="challenger" run={challengerRun} taskSlug={taskSlug} />
      </div>
    </section>
  );
}
