"use client";

import { useEffect, useState } from "react";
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

function formatDuration(ms: number): string {
  if (!ms) return "—";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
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

function formatCost(cost: number | null): string {
  if (cost === null) return "N/A";
  return `$${cost.toFixed(4)}`;
}

function statusBadgeClass(status: string): string {
  if (status === "completed") return "badge badge-emerald";
  if (status === "running" || status === "provisioning" || status === "grading") {
    return "badge badge-cyan";
  }
  if (status === "failed") return "badge badge-rose";
  if (status === "cancelled") return "badge badge-amber";
  return "badge";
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
  role,
  run,
  events,
  placeholderTitle,
  placeholderModules,
}: {
  role: "baseline" | "challenger";
  run: LiveRunDoc | null;
  events: LiveEventDoc[];
  placeholderTitle: string;
  placeholderModules: string[];
}) {
  const [tab, setTab] = useState<"stream" | "eval" | "diff">("stream");
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const isChallenger = role === "challenger";
  const evalData = run?.evaluation;

  const isActive =
    run?.status === "provisioning" ||
    run?.status === "running" ||
    run?.status === "grading";

  useEffect(() => {
    if (!isActive || !run?.startedAt) return;
    const id = setInterval(() => setNowTs(Date.now()), 250);
    return () => clearInterval(id);
  }, [isActive, run?.startedAt]);

  const liveElapsedMs =
    isActive && run?.startedAt
      ? Math.max(run.metrics.elapsedMs, nowTs - run.startedAt)
      : run?.metrics.elapsedMs ?? 0;

  return (
    <section className={`lane-card ${isChallenger ? "challenger" : ""}`}>
      <header className="lane-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className={isChallenger ? "badge badge-cyan" : "badge"}>
              {isChallenger ? "CHALLENGER" : "BASELINE"}
            </span>
            <strong style={{ fontSize: 14 }}>
              {run ? `${run.harnessName} v${run.harnessVersion}` : placeholderTitle}
            </strong>
          </div>
          <div
            className="mono"
            style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}
          >
            {run
              ? `${run.modelLabel} · ${run.sandboxBackend}${run.sandboxId ? ` (${run.sandboxId.slice(0, 14)})` : ""}`
              : `Modules: ${placeholderModules.join(", ") || "4 core tools (sequential)"}`}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {run?.previewUrl && /^(https?:\/\/|\/api\/preview\/)/i.test(run.previewUrl) && (
            <a
              href={run.previewUrl}
              target="_blank"
              rel="noreferrer"
              className="badge badge-cyan"
              style={{ textDecoration: "none" }}
            >
              Preview <ExternalLink size={11} />
            </a>
          )}
          <span className={statusBadgeClass(run?.status ?? "idle")}>
            {run?.status ?? "ready"}
          </span>
        </div>
      </header>

      <div className="metrics-grid">
        <div className="metric-cell">
          <div className="metric-label">Verified</div>
          <div
            className="metric-value mono"
            style={{
              color: evalData
                ? evalData.passed
                  ? "var(--accent-emerald)"
                  : "var(--accent-rose)"
                : "var(--text-secondary)",
            }}
          >
            {evalData ? `${evalData.passedChecks}/${evalData.totalChecks}` : "—"}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Elapsed</div>
          <div className="metric-value mono">
            {run ? formatDuration(liveElapsedMs) : "—"}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Model / Tools</div>
          <div className="metric-value mono">
            {run ? `${run.metrics.modelCalls} / ${run.metrics.toolCalls}` : "—"}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Tokens (in/out)</div>
          <div className="metric-value mono" style={{ fontSize: 11.5 }}>
            {run
              ? formatTokens(
                  run.metrics.inputTokens,
                  run.metrics.outputTokens,
                  run.metrics.cachedTokens,
                )
              : "—"}
          </div>
        </div>
        <div className="metric-cell">
          <div className="metric-label">Est. Cost</div>
          <div className="metric-value mono" style={{ fontSize: 12.5 }}>
            {run ? formatCost(run.metrics.estimatedCostUsd) : "—"}
          </div>
        </div>
      </div>

      <div className="lane-tabs">
        <button
          type="button"
          className={`tab-btn ${tab === "stream" ? "active" : ""}`}
          onClick={() => setTab("stream")}
        >
          Live Stream ({events.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "eval" ? "active" : ""}`}
          onClick={() => setTab("eval")}
        >
          Verification {evalData ? `(${Math.round(evalData.score * 100)}%)` : ""}
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === "diff" ? "active" : ""}`}
          onClick={() => setTab("diff")}
        >
          Files ({run?.changedFiles.length ?? 0})
        </button>
      </div>

      <div className="event-stream">
        {run?.errorMessage && (
          <div
            className="event-row"
            style={{ borderColor: "rgba(244,63,94,0.45)", background: "rgba(244,63,94,0.08)" }}
          >
            <div className="event-row-head" style={{ color: "#fda4af" }}>
              <span>Execution Error</span>
            </div>
            <div className="event-detail mono">{run.errorMessage}</div>
          </div>
        )}

        {tab === "stream" && (
          <>
            {events.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                Launch a live race or run the recorded replay to stream real-time Convex events here.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev._id} className="event-row">
                  <div className="event-row-head">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <EventIcon kind={ev.kind} />
                      <span>{ev.title}</span>
                    </span>
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                      #{ev.seq}
                    </span>
                  </div>
                  <div className="event-detail mono">{ev.detail}</div>
                </div>
              ))
            )}
          </>
        )}

        {tab === "eval" && (
          <>
            {!evalData ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                Independent hidden grader results will appear here once the run completes.
              </div>
            ) : (
              <>
                <div className="event-row">
                  <div className="event-row-head">
                    <span>{evalData.summary}</span>
                    <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {evalData.evaluatorVersion}
                    </span>
                  </div>
                </div>
                {evalData.checks.map((chk) => (
                  <div key={chk.id} className="event-row">
                    <div className="event-row-head">
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        {chk.passed ? (
                          <CheckCircle2 size={14} color="#10b981" />
                        ) : (
                          <XCircle size={14} color="#f43f5e" />
                        )}
                        <span>{chk.name}</span>
                      </span>
                      <span className="badge">{chk.category}</span>
                    </div>
                    <div className="event-detail mono">{chk.detail}</div>
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {tab === "diff" && (
          <>
            {!run || run.changedFiles.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                No modified files recorded yet.
              </div>
            ) : (
              <>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {run.changedFiles.map((file) => (
                    <span key={file} className="badge badge-emerald mono">
                      {file}
                    </span>
                  ))}
                </div>
                {run.diffPreview && (
                  <pre className="code-block mono" style={{ marginTop: 8 }}>
                    {run.diffPreview}
                  </pre>
                )}
              </>
            )}
          </>
        )}
      </div>
    </section>
  );
}
