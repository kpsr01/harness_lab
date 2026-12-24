"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Code2,
  FlaskConical,
  History,
  Layers,
  Play,
  Radio,
  RotateCcw,
  Square,
  Terminal,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ExportModal } from "@/components/ExportModal";
import { HarnessBuilder } from "@/components/HarnessBuilder";
import { PartnerStackModal } from "@/components/PartnerStackModal";
import { RunLane, type LiveEventDoc, type LiveRunDoc } from "@/components/RunLane";
import { SideBySideUiPreview } from "@/components/SideBySideUiPreview";
import {
  computeHarnessDiff,
  createBaselineHarness,
  createDefaultChallengerHarness,
} from "@/lib/modules/registry";
import type {
  HarnessConfig,
  MemoryMode,
  ModelProvider,
  PartnerReadiness,
  SandboxBackend,
} from "@/lib/types/harness";

interface ReadinessTask {
  slug: string;
  title: string;
  category: string;
  difficulty: string;
  description: string;
  instructions: string;
  baseCommit: string;
  snapshotHash: string;
  evaluatorVersion: string;
  memoryFollowUpOf?: string;
  recommendedModules: string[];
}

export function HarnessLabApp() {
  const [tasks, setTasks] = useState<ReadinessTask[]>([]);
  const [partners, setPartners] = useState<PartnerReadiness[]>([]);
  const [providers, setProviders] = useState<
    Record<ModelProvider, { configured: boolean; envVar: string }>
  >({
    anthropic: { configured: false, envVar: "ANTHROPIC_API_KEY" },
    openai: { configured: false, envVar: "OPENAI_API_KEY" },
    google: { configured: false, envVar: "GEMINI_API_KEY" },
    "openai-compatible": { configured: false, envVar: "OPENAI_COMPATIBLE_API_KEY" },
  });

  const [selectedTaskSlug, setSelectedTaskSlug] = useState("react-kanban-bugfix");
  const [sandboxBackend, setSandboxBackend] = useState<SandboxBackend>("local-isolated");
  const [memoryMode, setMemoryMode] = useState<MemoryMode>("cold");

  const [baseline, setBaseline] = useState<HarnessConfig>(() => createBaselineHarness());
  const [challenger, setChallenger] = useState<HarnessConfig>(() =>
    createDefaultChallengerHarness(["parallel_tools"]),
  );

  const [selectedExperimentId, setSelectedExperimentId] =
    useState<Id<"experiments"> | null>(null);
  const [launching, setLaunching] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [showToolComparison, setShowToolComparison] = useState(true);
  const [showBuilder, setShowBuilder] = useState(true);
  const [showPartners, setShowPartners] = useState(false);
  const [exportBundle, setExportBundle] = useState<{
    filename: string;
    typescriptCode: string;
    configJson: string;
  } | null>(null);

  useEffect(() => {
    void fetch("/api/readiness")
      .then((r) => r.json())
      .then((data) => {
        setTasks(data.tasks ?? []);
        setPartners(data.partners ?? []);
        if (data.providers) setProviders(data.providers);
        const daytona = (data.partners ?? []).find(
          (p: PartnerReadiness) => p.id === "daytona",
        );
        if (daytona?.configured) {
          setSandboxBackend("daytona");
        }
      })
      .catch(() => {});
  }, []);

  const recentExperiments = useQuery(api.experiments.listRecentExperiments, { limit: 15 });
  const activeExperimentId =
    selectedExperimentId ??
    (recentExperiments && recentExperiments.length > 0
      ? recentExperiments[0]._id
      : null);

  const liveState = useQuery(
    api.experiments.getExperimentLiveState,
    activeExperimentId ? { experimentId: activeExperimentId } : "skip",
  );

  const activeTask = useMemo(
    () => tasks.find((t) => t.slug === selectedTaskSlug) ?? tasks[0],
    [tasks, selectedTaskSlug],
  );

  const configDiff = useMemo(
    () => computeHarnessDiff(baseline, challenger),
    [baseline, challenger],
  );

  const isRunning =
    liveState?.experiment.status === "running" ||
    liveState?.experiment.status === "queued";

  const activeProviderReady = providers[baseline.model.provider]?.configured ?? false;

  const handleLaunchLive = async () => {
    setBannerError(null);
    setLaunching(true);
    try {
      const res = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "live",
          taskSlug: selectedTaskSlug,
          baseline,
          challenger,
          sandboxBackend,
          memoryMode,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to launch experiment.");
      }
      setSelectedExperimentId(data.experimentId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunching(false);
    }
  };

  const handleLaunchReplay = async () => {
    setBannerError(null);
    setLaunching(true);
    try {
      const res = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "replay" }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to launch recorded replay.");
      }
      setSelectedExperimentId(data.experimentId);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      setLaunching(false);
    }
  };

  const handleCancel = async () => {
    if (!activeExperimentId) return;
    await fetch(`/api/experiments/${activeExperimentId}/cancel`, { method: "POST" });
  };

  const handleExport = async () => {
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ harness: challenger }),
    });
    const data = await res.json();
    if (res.ok) {
      setExportBundle(data);
    }
  };

  const handleForkBaseline = () => {
    setChallenger({
      ...baseline,
      name: `Challenger v${challenger.version + 1}`,
      slug: `challenger-v${challenger.version + 1}`,
      version: challenger.version + 1,
      parentSlug: baseline.slug,
      enabledModules: [],
      toolExecutionMode: "sequential",
    });
  };

  const displayedDiff = liveState?.experiment.changedVariables ?? configDiff;
  const multiVarWarning = liveState
    ? liveState.experiment.multiVariableWarning
    : configDiff.length > 1;

  return (
    <div className="lab-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <FlaskConical size={17} />
          </div>
          <div>
            <div className="brand-title">Harness Lab</div>
            <div className="brand-sub">Pi Core · Convex Realtime · Controlled A/B Arena</div>
          </div>
          <span className="badge badge-emerald mono">
            <Radio size={11} /> CONVEX LIVE
          </span>
        </div>

        <div className="controls-row">
          <select
            className="select-input"
            value={selectedTaskSlug}
            onChange={(e) => setSelectedTaskSlug(e.target.value)}
            aria-label="Select coding challenge"
          >
            {tasks.map((t) => (
              <option key={t.slug} value={t.slug}>
                {t.title}
              </option>
            ))}
          </select>

          <select
            className="select-input mono"
            value={sandboxBackend}
            onChange={(e) => setSandboxBackend(e.target.value as SandboxBackend)}
            aria-label="Select sandbox backend"
          >
            <option value="local-isolated">sandbox: local-isolated</option>
            <option value="daytona">sandbox: daytona</option>
            <option value="instabox">sandbox: instabox</option>
          </select>

          <select
            className="select-input mono"
            value={memoryMode}
            onChange={(e) => setMemoryMode(e.target.value as MemoryMode)}
            aria-label="Select memory mode"
          >
            <option value="cold">memory: cold</option>
            <option value="warm">memory: warm</option>
            <option value="held_out">memory: held-out</option>
          </select>

          {isRunning ? (
            <button type="button" className="btn btn-danger" onClick={handleCancel}>
              <Square size={13} /> Cancel Run
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={launching}
              onClick={handleLaunchLive}
            >
              <Play size={13} /> {launching ? "Starting..." : "Launch Live Race"}
            </button>
          )}

          <button
            type="button"
            className="btn btn-replay"
            disabled={launching}
            onClick={handleLaunchReplay}
            title="Streams a clearly labeled authentic recorded experiment through live Convex subscriptions"
          >
            <RotateCcw size={13} /> Recorded Replay
          </button>

          <button type="button" className="btn" onClick={handleExport}>
            <Code2 size={13} /> Export
          </button>

          <button type="button" className="btn" onClick={() => setShowPartners(true)}>
            <Layers size={13} /> Partners ({partners.filter((p) => p.configured).length}/{partners.length || 10})
          </button>

          <button
            type="button"
            className="btn"
            onClick={() => setShowBuilder((v) => !v)}
          >
            {showBuilder ? "Hide Builder" : "Show Builder"}
          </button>
        </div>
      </header>

      {/* Experiment Integrity & Config Diff Strip */}
      <div className="diff-strip">
        <div className="diff-chips">
          <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>
            CONFIG DIFF:
          </span>
          {displayedDiff.length === 0 ? (
            <span className="badge">Identical control run (0 changes)</span>
          ) : (
            displayedDiff.map((item) => (
              <span key={item.field} className="diff-chip mono">
                <strong>{item.field}:</strong>{" "}
                <span style={{ color: "var(--text-muted)" }}>{item.baselineValue}</span>
                <span>→</span>
                <span style={{ color: "var(--accent-cyan)" }}>{item.challengerValue}</span>
              </span>
            ))
          )}
          {multiVarWarning ? (
            <span className="badge badge-amber">
              <AlertTriangle size={11} /> Multi-variable ({displayedDiff.length} diffs)
            </span>
          ) : displayedDiff.length === 1 ? (
            <span className="badge badge-emerald">Controlled single-variable A/B</span>
          ) : null}
          {liveState?.experiment.runMode === "replay" && (
            <span className="badge badge-amber">RECORDED REPLAY BACKUP</span>
          )}
        </div>

        <div className="diff-chips mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
          {activeTask && (
            <>
              <span>snapshot:{activeTask.snapshotHash}</span>
              <span>·</span>
              <span>grader:{activeTask.evaluatorVersion}</span>
            </>
          )}
        </div>
      </div>

      <main className="main-workspace">
        {!activeProviderReady && (
          <div
            className="panel-card"
            style={{
              borderColor: "rgba(245, 158, 11, 0.4)",
              background: "rgba(245, 158, 11, 0.06)",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              padding: "10px 14px",
            }}
          >
            <div style={{ fontSize: 12.5 }}>
              <strong style={{ color: "#fbbf24" }}>Live LLM key not configured for {baseline.model.provider}:</strong>{" "}
              Set <code className="mono">{providers[baseline.model.provider]?.envVar}</code> in{" "}
              <code className="mono">.env.local</code> for live Pi runs, or click{" "}
              <strong>Recorded Replay</strong> to watch a clearly labeled authentic experiment stream live via Convex.
            </div>
          </div>
        )}

        {bannerError && (
          <div
            className="panel-card"
            style={{
              borderColor: "rgba(244, 63, 94, 0.5)",
              background: "rgba(244, 63, 94, 0.08)",
              padding: "10px 14px",
              fontSize: 12.5,
              color: "#fda4af",
            }}
          >
            <strong>Error:</strong> {bannerError}
          </div>
        )}

        {liveState?.experiment.orchestratorNote && (
          <div
            className="panel-card"
            style={{
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              fontSize: 12.5,
            }}
          >
            <div>
              <span className="badge badge-cyan" style={{ marginRight: 8 }}>
                MASTRA ORCHESTRATOR
              </span>
              <span>{liveState.experiment.orchestratorNote}</span>
            </div>
            <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
              status: {liveState.experiment.status}
            </span>
          </div>
        )}

        {/* TOP EXPANDABLE SECTION: Live Tool Calls, Metrics & Event Stream Comparison */}
        <section className="panel-card" style={{ padding: 14 }}>
          <button
            type="button"
            onClick={() => setShowToolComparison((v) => !v)}
            style={{
              width: "100%",
              background: "transparent",
              border: "none",
              color: "var(--text-primary)",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              cursor: "pointer",
              padding: 0,
              textAlign: "left",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {showToolComparison ? (
                <ChevronDown size={16} color="var(--accent-cyan)" />
              ) : (
                <ChevronRight size={16} color="var(--accent-cyan)" />
              )}
              <Terminal size={15} color="var(--accent-cyan)" />
              <h2 style={{ margin: 0, fontSize: 15 }}>
                Tool Calls &amp; Live Trace Comparison
              </h2>
              <span className="badge mono">
                {showToolComparison ? "Expanded" : "Collapsed"}
              </span>
            </div>

            <div className="diff-chips mono" style={{ fontSize: 11.5 }}>
              <span className="badge">
                Base: {liveState?.baselineRun?.metrics.toolCalls ?? 0} tools ·{" "}
                {liveState?.baselineRun?.metrics.estimatedCostUsd != null
                  ? `$${liveState.baselineRun.metrics.estimatedCostUsd.toFixed(4)}`
                  : "N/A"}
              </span>
              <span className="badge badge-cyan">
                Chal: {liveState?.challengerRun?.metrics.toolCalls ?? 0} tools ·{" "}
                {liveState?.challengerRun?.metrics.estimatedCostUsd != null
                  ? `$${liveState.challengerRun.metrics.estimatedCostUsd.toFixed(4)}`
                  : "N/A"}
              </span>
            </div>
          </button>

          {showToolComparison && (
            <div className="arena-grid" style={{ marginTop: 12 }}>
              <RunLane
                role="baseline"
                run={(liveState?.baselineRun as LiveRunDoc | null) ?? null}
                events={(liveState?.baselineEvents as LiveEventDoc[]) ?? []}
                placeholderTitle={`${baseline.name} v${baseline.version}`}
                placeholderModules={baseline.enabledModules}
              />
              <RunLane
                role="challenger"
                run={(liveState?.challengerRun as LiveRunDoc | null) ?? null}
                events={(liveState?.challengerEvents as LiveEventDoc[]) ?? []}
                placeholderTitle={`${challenger.name} v${challenger.version}`}
                placeholderModules={challenger.enabledModules}
              />
            </div>
          )}
        </section>

        {/* SIDE-BY-SIDE LIVE UI COMPARISON */}
        <SideBySideUiPreview
          taskSlug={liveState?.experiment.taskSlug ?? selectedTaskSlug}
          baselineRun={(liveState?.baselineRun as LiveRunDoc | null) ?? null}
          challengerRun={(liveState?.challengerRun as LiveRunDoc | null) ?? null}
        />

        {/* Visual Harness Builder */}
        {showBuilder && (
          <HarnessBuilder
            baseline={baseline}
            challenger={challenger}
            partners={partners}
            onChangeBaseline={setBaseline}
            onChangeChallenger={setChallenger}
            onForkBaseline={handleForkBaseline}
          />
        )}

        {/* Experiment History (Live Convex Query) */}
        <section className="panel-card">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <History size={15} color="var(--accent-cyan)" />
            <h2 style={{ margin: 0, fontSize: 14.5 }}>Experiment History (Convex)</h2>
            <span className="badge mono">{recentExperiments?.length ?? 0} runs</span>
          </div>
          {!recentExperiments || recentExperiments.length === 0 ? (
            <p style={{ margin: "10px 0 0", fontSize: 12.5, color: "var(--text-muted)" }}>
              No experiments recorded yet. Launch a live race or run the recorded replay above.
            </p>
          ) : (
            <div className="history-list">
              {recentExperiments.map((exp) => {
                const selected = exp._id === activeExperimentId;
                const bScore = exp.baselineRun?.evaluation
                  ? `${exp.baselineRun.evaluation.passedChecks}/${exp.baselineRun.evaluation.totalChecks}`
                  : "—";
                const cScore = exp.challengerRun?.evaluation
                  ? `${exp.challengerRun.evaluation.passedChecks}/${exp.challengerRun.evaluation.totalChecks}`
                  : "—";
                return (
                  <button
                    key={exp._id}
                    type="button"
                    className={`history-item ${selected ? "selected" : ""}`}
                    onClick={() => setSelectedExperimentId(exp._id)}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <strong style={{ fontSize: 12.5 }}>{exp.title}</strong>
                      <span className="badge mono">{exp.status}</span>
                    </div>
                    <div
                      className="mono"
                      style={{
                        fontSize: 11,
                        color: "var(--text-secondary)",
                        marginTop: 6,
                      }}
                    >
                      Baseline: {bScore} · Challenger: {cScore} · {exp.sandboxBackend}
                      {exp.runMode === "replay" ? " · REPLAY" : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {exportBundle && (
        <ExportModal
          filename={exportBundle.filename}
          typescriptCode={exportBundle.typescriptCode}
          configJson={exportBundle.configJson}
          onClose={() => setExportBundle(null)}
        />
      )}

      {showPartners && (
        <PartnerStackModal
          partners={partners}
          providers={providers}
          onClose={() => setShowPartners(false)}
        />
      )}
    </div>
  );
}
