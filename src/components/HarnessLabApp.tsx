"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "convex/react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  FlaskConical,
  GitFork,
  History,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Terminal,
  X,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ExportModal } from "@/components/ExportModal";
import { PartnerStackModal } from "@/components/PartnerStackModal";
import { RunLane, type LiveEventDoc, type LiveRunDoc } from "@/components/RunLane";
import { SideBySideUiPreview } from "@/components/SideBySideUiPreview";
import {
  computeHarnessDiff,
  createBaselineHarness,
  createDefaultChallengerHarness,
  MODULE_LIST,
  PROVIDER_MODELS,
} from "@/lib/modules/registry";
import type {
  CustomTaskInput,
  HarnessConfig,
  MemoryMode,
  ModelProvider,
  ModuleId,
  PartnerReadiness,
  SandboxBackend,
  ThinkingLevel,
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
  recommendedModules: ModuleId[];
  defaultMemoryMode?: MemoryMode;
}

type WizardStep = 1 | 2 | 3 | 4 | 5;

const STEPS: Array<{ id: WizardStep; label: string }> = [
  { id: 1, label: "Task" },
  { id: 2, label: "Models" },
  { id: 3, label: "Harness 1" },
  { id: 4, label: "Harness 2" },
  { id: 5, label: "Compare" },
];

const THINKING_LEVELS: Array<{ id: ThinkingLevel; label: string }> = [
  { id: "off", label: "Off" },
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

function HarnessModelColumn({
  title,
  subtitle,
  harness,
  providers,
  onUpdateModel,
}: {
  title: string;
  subtitle: string;
  harness: HarnessConfig;
  providers: Record<ModelProvider, { configured: boolean; envVar: string }>;
  onUpdateModel: (patch: Partial<HarnessConfig["model"]>) => void;
}) {
  const activeProviderReady = providers[harness.model.provider]?.configured ?? false;

  return (
    <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div>
        <div style={{ fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em" }}>{title}</div>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{subtitle}</div>
      </div>

      <div className="field-group">
        <span className="field-label">Provider</span>
        <div className="segmented" style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(3, 1fr)" }}>
          {(["anthropic", "openai", "google"] as ModelProvider[]).map((p) => {
            const ready = providers[p]?.configured;
            return (
              <button
                key={p}
                type="button"
                className={`segmented-btn ${harness.model.provider === p ? "active" : ""}`}
                onClick={() =>
                  onUpdateModel({
                    provider: p,
                    modelId: PROVIDER_MODELS[p][0].id,
                  })
                }
                style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6 }}
              >
                <span className={`status-dot ${ready ? "ready" : "warn"}`} />
                <span style={{ textTransform: "capitalize" }}>{p}</span>
              </button>
            );
          })}
        </div>
        {!activeProviderReady && (
          <span style={{ fontSize: 11.5, color: "#fbbf24", marginTop: 4 }}>
            <code className="mono">{providers[harness.model.provider]?.envVar}</code> not set on server.
          </span>
        )}
      </div>

      <div className="field-group">
        <span className="field-label">Latest 3 Models ({harness.model.provider})</span>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {PROVIDER_MODELS[harness.model.provider].map((m) => (
            <button
              key={m.id}
              type="button"
              className={`choice-card ${harness.model.modelId === m.id ? "selected" : ""}`}
              style={{ padding: "12px 14px", gap: 4 }}
              onClick={() => onUpdateModel({ modelId: m.id })}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                <span className="choice-title" style={{ fontSize: 13.5 }}>{m.label}</span>
                <span className="badge">{m.tier}</span>
              </div>
              <span className="choice-body" style={{ fontSize: 12 }}>{m.note}</span>
              <span className="mono" style={{ fontSize: 10.5, color: "var(--text-muted)" }}>
                {m.id}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">Reasoning Effort</span>
        <div className="segmented" style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(4, 1fr)" }}>
          {THINKING_LEVELS.map((lvl) => {
            const active = (harness.model.thinkingLevel ?? "off") === lvl.id;
            return (
              <button
                key={lvl.id}
                type="button"
                className={`segmented-btn ${active ? "active" : ""}`}
                onClick={() => onUpdateModel({ thinkingLevel: lvl.id })}
              >
                {lvl.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function HarnessLabApp() {
  const [step, setStep] = useState<WizardStep>(1);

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

  // Step 1 state: Task + Sandbox + Memory
  const [selectedTaskSlug, setSelectedTaskSlug] = useState("react-kanban-bugfix");
  const [customTask, setCustomTask] = useState<CustomTaskInput>({
    title: "Build Interactive Pricing Calculator",
    instructions:
      "Create a self-contained interactive pricing calculator in index.html with monthly/annual billing toggle, seat slider, and instant total calculation.",
    starterFileName: "index.html",
    starterFileContent:
      "<!doctype html>\n<html><head><meta charset=\"utf-8\"><title>Pricing</title></head><body><h1>Pricing Calculator</h1></body></html>",
    verifyCommand: "",
  });
  const [sandboxBackend, setSandboxBackend] = useState<SandboxBackend>("local-isolated");
  const [memoryMode, setMemoryMode] = useState<MemoryMode>("cold");

  // Step 2-4 state: Per-harness configs
  const [baseline, setBaseline] = useState<HarnessConfig>(() => createBaselineHarness());
  const [challenger, setChallenger] = useState<HarnessConfig>(() =>
    createDefaultChallengerHarness([
      "plan_mode",
      "goal_mode",
      "parallel_tools",
      "anchor_browser",
    ]),
  );
  const [showAdvancedBudgets, setShowAdvancedBudgets] = useState(false);

  // Step 5 state: Live Comparison
  const [selectedExperimentId, setSelectedExperimentId] =
    useState<Id<"experiments"> | null>(null);
  const [launching, setLaunching] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [showToolComparison, setShowToolComparison] = useState(false);

  // Modals
  const [showHistory, setShowHistory] = useState(false);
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

  const recentExperiments = useQuery(api.experiments.listRecentExperiments, { limit: 20 });
  const activeExperimentId =
    selectedExperimentId ??
    (recentExperiments && recentExperiments.length > 0
      ? recentExperiments[0]._id
      : null);

  const liveState = useQuery(
    api.experiments.getExperimentLiveState,
    activeExperimentId ? { experimentId: activeExperimentId } : "skip",
  );

  const partnerMap = useMemo(
    () => new Map(partners.map((p) => [p.id, p])),
    [partners],
  );

  const configDiff = useMemo(
    () => computeHarnessDiff(baseline, challenger),
    [baseline, challenger],
  );

  const isRunning =
    liveState?.experiment.status === "running" ||
    liveState?.experiment.status === "queued";

  const activeTask = useMemo(
    () => tasks.find((t) => t.slug === selectedTaskSlug),
    [tasks, selectedTaskSlug],
  );

  const handleSelectTask = (slug: string) => {
    setSelectedTaskSlug(slug);
    const task = tasks.find((t) => t.slug === slug);
    if (task) {
      setMemoryMode(task.defaultMemoryMode ?? "cold");
      const rec = task.recommendedModules ?? [];
      setChallenger((prev) => ({
        ...prev,
        version: prev.version + 1,
        enabledModules: [...rec],
        toolExecutionMode: rec.includes("parallel_tools")
          ? "parallel"
          : "sequential",
      }));
    }
  };

  const updateBaselineModel = (patch: Partial<HarnessConfig["model"]>) => {
    setBaseline((b) => ({ ...b, model: { ...b.model, ...patch } }));
  };

  const updateChallengerModel = (patch: Partial<HarnessConfig["model"]>) => {
    setChallenger((c) => ({ ...c, model: { ...c.model, ...patch } }));
  };

  const syncChallengerModelFromBaseline = () => {
    setChallenger((c) => ({ ...c, model: { ...baseline.model } }));
  };

  const updateSharedBudgets = (patch: Partial<HarnessConfig["budgets"]>) => {
    setBaseline((b) => ({ ...b, budgets: { ...b.budgets, ...patch } }));
    setChallenger((c) => ({ ...c, budgets: { ...c.budgets, ...patch } }));
  };

  const toggleModule = (target: "baseline" | "challenger", id: ModuleId) => {
    const updater = (prev: HarnessConfig): HarnessConfig => {
      const exists = prev.enabledModules.includes(id);
      const nextModules = exists
        ? prev.enabledModules.filter((m) => m !== id)
        : [...prev.enabledModules, id];
      return {
        ...prev,
        version: prev.version + 1,
        toolExecutionMode: nextModules.includes("parallel_tools")
          ? "parallel"
          : "sequential",
        enabledModules: nextModules,
      };
    };
    if (target === "baseline") setBaseline(updater);
    else setChallenger(updater);
  };

  const handleForkHarness1To2 = () => {
    setChallenger({
      ...baseline,
      name: "Harness 2 (Challenger)",
      slug: `harness-2-v${challenger.version + 1}`,
      version: challenger.version + 1,
      parentSlug: baseline.slug,
      enabledModules: [...baseline.enabledModules],
    });
  };

  const handleApplyRecommendedToH2 = () => {
    if (!activeTask?.recommendedModules) return;
    const rec = activeTask.recommendedModules;
    setChallenger((prev) => ({
      ...prev,
      version: prev.version + 1,
      enabledModules: [...rec],
      toolExecutionMode: rec.includes("parallel_tools")
        ? "parallel"
        : "sequential",
    }));
  };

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
          ...(selectedTaskSlug === "custom" ? { customTask } : {}),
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
      setShowToolComparison(false);
      setStep(5);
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
      setShowToolComparison(false);
      setStep(5);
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
    if (res.ok) setExportBundle(data);
  };

  const displayedDiff = liveState?.experiment.changedVariables ?? configDiff;
  const multiVarWarning = liveState
    ? liveState.experiment.multiVariableWarning
    : configDiff.length > 1;

  const canProceedStep1 =
    selectedTaskSlug !== "custom" ||
    (customTask.title.trim().length > 0 && customTask.instructions.trim().length > 0);

  return (
    <div className="studio-shell">
      {/* Minimal Studio Top Bar */}
      <header className="studio-nav">
        <button
          type="button"
          className="studio-brand"
          onClick={() => setStep(1)}
        >
          <span className="studio-logo">
            <FlaskConical size={14} />
          </span>
          <span className="studio-wordmark">Harness Lab</span>
        </button>

        <nav className="stepper" aria-label="Experiment setup steps">
          {STEPS.map((s) => {
            const isActive = step === s.id;
            const isDone = step > s.id;
            const disabled = s.id === 5 && !activeExperimentId;
            return (
              <button
                key={s.id}
                type="button"
                disabled={disabled}
                className={`step-pill ${isActive ? "active" : ""} ${isDone ? "done" : ""}`}
                onClick={() => setStep(s.id)}
              >
                <span className="step-num">
                  {isDone ? <Check size={11} /> : s.id}
                </span>
                <span>{s.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="nav-actions">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setShowHistory(true)}
          >
            <History size={14} /> History
            {recentExperiments && recentExperiments.length > 0 && (
              <span className="mono" style={{ opacity: 0.7 }}>
                ({recentExperiments.length})
              </span>
            )}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => setShowPartners(true)}
          >
            <Layers size={14} /> Stack ({partners.filter((p) => p.configured).length}/{partners.length || 8})
          </button>
          <button
            type="button"
            className="btn"
            disabled={launching}
            onClick={handleLaunchReplay}
            title="Watch a clearly labeled recorded experiment stream live via Convex"
          >
            <RotateCcw size={13} /> Demo Replay
          </button>
        </div>
      </header>

      {/* STEP 1: SELECT TASK (SEEDED OR CUSTOM) */}
      {step === 1 && (
        <main className="wizard-stage">
          <div className="wizard-head">
            <div className="wizard-eyebrow">Step 1 of 4 · Task</div>
            <h1 className="wizard-title">Choose a coding challenge</h1>
            <p className="wizard-desc">
              Each default challenge highlights a specific harness &amp; partner capability (Anchor Browser, Firecrawl Docs, or Supermemory) against the minimal 4-tool baseline — or define your own custom task.
            </p>
          </div>

          <div className="choice-grid">
            {tasks.map((task) => {
              const selected = selectedTaskSlug === task.slug;
              return (
                <button
                  key={task.slug}
                  type="button"
                  className={`choice-card ${selected ? "selected" : ""}`}
                  onClick={() => handleSelectTask(task.slug)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%" }}>
                    <span className="choice-title">{task.title}</span>
                    <span className="badge mono">{task.difficulty}</span>
                  </div>
                  <p className="choice-body" style={{ margin: 0 }}>
                    {task.description}
                  </p>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 4 }}>
                    {(task.recommendedModules ?? []).map((m) => (
                      <span key={m} className="badge mono" style={{ fontSize: 10 }}>
                        {m}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              className={`choice-card ${selectedTaskSlug === "custom" ? "selected" : ""}`}
              onClick={() => setSelectedTaskSlug("custom")}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%" }}>
                <span className="choice-title" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <Plus size={15} /> Custom Task
                </span>
                <span className="badge mono">custom</span>
              </div>
              <p className="choice-body" style={{ margin: 0 }}>
                Write your own coding prompt, optional starter file (e.g. <code className="mono">index.html</code> for live side-by-side UI preview &amp; Anchor Browser inspection), and verification command.
              </p>
            </button>
          </div>

          {selectedTaskSlug === "custom" && (
            <div
              className="panel-card"
              style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 14 }}
            >
              <div className="field-group">
                <label className="field-label" htmlFor="custom-title">
                  Task Title
                </label>
                <input
                  id="custom-title"
                  className="text-input"
                  value={customTask.title}
                  onChange={(e) =>
                    setCustomTask((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g. Build Interactive Pricing Calculator"
                />
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="custom-instructions">
                  Task Instructions
                </label>
                <textarea
                  id="custom-instructions"
                  className="textarea-input"
                  value={customTask.instructions}
                  onChange={(e) =>
                    setCustomTask((prev) => ({ ...prev, instructions: e.target.value }))
                  }
                  placeholder="Describe exactly what both agents should build or fix..."
                />
              </div>

              <div className="choice-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="custom-file">
                    Starter File Name (use index.html for live UI preview)
                  </label>
                  <input
                    id="custom-file"
                    className="text-input mono"
                    value={customTask.starterFileName ?? ""}
                    onChange={(e) =>
                      setCustomTask((prev) => ({
                        ...prev,
                        starterFileName: e.target.value,
                      }))
                    }
                    placeholder="index.html"
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="custom-verify">
                    Verification Command (optional)
                  </label>
                  <input
                    id="custom-verify"
                    className="text-input mono"
                    value={customTask.verifyCommand ?? ""}
                    onChange={(e) =>
                      setCustomTask((prev) => ({
                        ...prev,
                        verifyCommand: e.target.value,
                      }))
                    }
                    placeholder="e.g. node test.mjs"
                  />
                </div>
              </div>

              {customTask.starterFileName?.trim() && (
                <div className="field-group">
                  <label className="field-label" htmlFor="custom-content">
                    Starter File Contents
                  </label>
                  <textarea
                    id="custom-content"
                    className="textarea-input mono"
                    style={{ minHeight: 84, fontSize: 12 }}
                    value={customTask.starterFileContent ?? ""}
                    onChange={(e) =>
                      setCustomTask((prev) => ({
                        ...prev,
                        starterFileContent: e.target.value,
                      }))
                    }
                  />
                </div>
              )}
            </div>
          )}

          {/* Sandbox & Memory Row */}
          <div
            style={{
              marginTop: 20,
              display: "flex",
              flexWrap: "wrap",
              gap: 16,
              alignItems: "center",
              justifyContent: "space-between",
              padding: "14px 16px",
              borderRadius: "var(--radius-md)",
              background: "var(--bg-surface)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span className="field-label">Sandbox</span>
              <div className="segmented">
                {(["daytona", "local-isolated", "instabox"] as SandboxBackend[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`segmented-btn mono ${sandboxBackend === b ? "active" : ""}`}
                    onClick={() => setSandboxBackend(b)}
                  >
                    {b}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span className="field-label">Memory</span>
              <div className="segmented">
                {(["cold", "warm", "held_out"] as MemoryMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`segmented-btn mono ${memoryMode === m ? "active" : ""}`}
                    onClick={() => setMemoryMode(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="wizard-footer">
            <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
              Both harnesses run in separate isolated sandboxes from the same starting snapshot.
            </span>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={!canProceedStep1}
              onClick={() => setStep(2)}
            >
              Continue to Models <ArrowRight size={15} />
            </button>
          </div>
        </main>
      )}

      {/* STEP 2: PER-HARNESS MODEL & REASONING */}
      {step === 2 && (
        <main className="wizard-stage" style={{ width: "min(1020px, 100%)" }}>
          <div
            className="wizard-head"
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "flex-end",
              gap: 12,
            }}
          >
            <div>
              <div className="wizard-eyebrow">Step 2 of 4 · Per-Harness Model &amp; Reasoning</div>
              <h1 className="wizard-title">Choose model &amp; reasoning per harness</h1>
              <p className="wizard-desc">
                Keep both identical to isolate tool impact, or pit a smaller model with better tools against a flagship model baseline.
              </p>
            </div>
            <button
              type="button"
              className="btn"
              onClick={syncChallengerModelFromBaseline}
            >
              <Copy size={13} /> Sync H2 Model to Match H1
            </button>
          </div>

          <div className="choice-grid">
            <HarnessModelColumn
              title="Harness 1 (Baseline)"
              subtitle="Control model & reasoning level"
              harness={baseline}
              providers={providers}
              onUpdateModel={updateBaselineModel}
            />
            <HarnessModelColumn
              title="Harness 2 (Challenger)"
              subtitle="Challenger model & reasoning level"
              harness={challenger}
              providers={providers}
              onUpdateModel={updateChallengerModel}
            />
          </div>

          <div style={{ marginTop: 18 }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ paddingLeft: 0 }}
              onClick={() => setShowAdvancedBudgets((v) => !v)}
            >
              {showAdvancedBudgets ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Shared Execution Budgets ({baseline.budgets.maxTurns} turns · {baseline.budgets.maxToolCalls} tool calls · {Math.round(baseline.budgets.timeoutMs / 1000)}s)
            </button>
            {showAdvancedBudgets && (
              <div
                className="panel-card"
                style={{
                  marginTop: 10,
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: 12,
                }}
              >
                <div className="field-group">
                  <label className="field-label" htmlFor="max-turns">Max Turns</label>
                  <input
                    id="max-turns"
                    type="number"
                    min={4}
                    max={40}
                    className="text-input mono"
                    value={baseline.budgets.maxTurns}
                    onChange={(e) =>
                      updateSharedBudgets({ maxTurns: Number(e.target.value) || 16 })
                    }
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="max-tools">Max Tool Calls</label>
                  <input
                    id="max-tools"
                    type="number"
                    min={6}
                    max={80}
                    className="text-input mono"
                    value={baseline.budgets.maxToolCalls}
                    onChange={(e) =>
                      updateSharedBudgets({ maxToolCalls: Number(e.target.value) || 36 })
                    }
                  />
                </div>
                <div className="field-group">
                  <label className="field-label" htmlFor="timeout-sec">Timeout (seconds)</label>
                  <input
                    id="timeout-sec"
                    type="number"
                    min={30}
                    max={280}
                    className="text-input mono"
                    value={Math.round(baseline.budgets.timeoutMs / 1000)}
                    onChange={(e) =>
                      updateSharedBudgets({
                        timeoutMs: (Number(e.target.value) || 180) * 1000,
                      })
                    }
                  />
                </div>
              </div>
            )}
          </div>

          <div className="wizard-footer">
            <button type="button" className="btn btn-lg" onClick={() => setStep(1)}>
              <ArrowLeft size={15} /> Back
            </button>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => setStep(3)}
            >
              Configure Harness 1 Tools <ArrowRight size={15} />
            </button>
          </div>
        </main>
      )}

      {/* STEP 3: HARNESS 1 (BASELINE) TOOLS */}
      {step === 3 && (
        <main className="wizard-stage">
          <div className="wizard-head">
            <div className="wizard-eyebrow">
              Step 3 of 4 · Harness 1 ({baseline.model.modelId} · reasoning: {baseline.model.thinkingLevel ?? "off"})
            </div>
            <h1 className="wizard-title">Configure Harness 1 tools</h1>
            <p className="wizard-desc">
              Starts as the pure Pi core baseline: <code className="mono">read</code>, <code className="mono">write</code>, <code className="mono">edit</code>, and <code className="mono">bash</code> (sequential). Leave all modules off for a clean control run, or toggle modules below.
            </p>
          </div>

          <div className="module-list">
            {MODULE_LIST.map((mod) => {
              const enabled = baseline.enabledModules.includes(mod.id);
              const partner = mod.partnerId ? partnerMap.get(mod.partnerId) : undefined;
              const needsKey =
                partner && !partner.configured && partner.requiredEnvVars.length > 0;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  className={`module-row ${enabled ? "enabled" : ""}`}
                  onClick={() => toggleModule("baseline", mod.id)}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="choice-title" style={{ fontSize: 13.5 }}>
                        {mod.name}
                      </span>
                      <span className={enabled ? "badge badge-emerald mono" : "badge mono"} style={{ fontSize: 10 }}>
                        {enabled ? "ON" : "OFF"}
                      </span>
                    </div>
                    <div className="choice-body" style={{ fontSize: 12, marginTop: 4 }}>
                      {mod.effectSummary}
                    </div>
                    {mod.partnerId && (
                      <div style={{ marginTop: 8 }}>
                        <span className={needsKey ? "badge badge-amber" : "badge badge-emerald"}>
                          {partner?.name ?? mod.partnerId} · {needsKey ? "key unset" : "live"}
                        </span>
                      </div>
                    )}
                  </div>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="wizard-footer">
            <button type="button" className="btn btn-lg" onClick={() => setStep(2)}>
              <ArrowLeft size={15} /> Back
            </button>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => setStep(4)}
            >
              Configure Harness 2 Tools <ArrowRight size={15} />
            </button>
          </div>
        </main>
      )}

      {/* STEP 4: HARNESS 2 (CHALLENGER) TOOLS & RUN */}
      {step === 4 && (
        <main className="wizard-stage">
          <div
            className="wizard-head"
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "flex-end",
              gap: 12,
            }}
          >
            <div>
              <div className="wizard-eyebrow">
                Step 4 of 4 · Harness 2 ({challenger.model.modelId} · reasoning: {challenger.model.thinkingLevel ?? "off"})
              </div>
              <h1 className="wizard-title">Configure Harness 2 &amp; launch</h1>
              <p className="wizard-desc">
                Toggle tools on Harness 2 and review the exact configuration delta before racing both agents.
              </p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {activeTask && (
                <button
                  type="button"
                  className="btn"
                  onClick={handleApplyRecommendedToH2}
                >
                  <Sparkles size={13} /> Recommended for Task
                </button>
              )}
              <button type="button" className="btn" onClick={handleForkHarness1To2}>
                <GitFork size={13} /> Copy H1
              </button>
            </div>
          </div>

          {/* Exact Delta Preview */}
          <div
            className="panel-card"
            style={{
              marginBottom: 16,
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div className="diff-chips">
              <span className="field-label" style={{ marginRight: 4 }}>
                DELTA:
              </span>
              {configDiff.length === 0 ? (
                <span className="badge">Identical control run (0 differences)</span>
              ) : (
                configDiff.map((item) => (
                  <span key={item.field} className="diff-chip mono">
                    <strong>{item.field}:</strong> {item.baselineValue} → {item.challengerValue}
                  </span>
                ))
              )}
            </div>
            {configDiff.length > 1 ? (
              <span className="badge badge-amber">
                <AlertTriangle size={11} /> Multi-variable ({configDiff.length})
              </span>
            ) : configDiff.length === 1 ? (
              <span className="badge badge-emerald">Controlled single-variable A/B</span>
            ) : null}
          </div>

          {bannerError && (
            <div
              className="panel-card"
              style={{
                marginBottom: 16,
                borderColor: "rgba(239,68,68,0.45)",
                color: "#fca5a5",
                fontSize: 13,
              }}
            >
              {bannerError}
            </div>
          )}

          <div className="module-list">
            {MODULE_LIST.map((mod) => {
              const enabled = challenger.enabledModules.includes(mod.id);
              const partner = mod.partnerId ? partnerMap.get(mod.partnerId) : undefined;
              const needsKey =
                partner && !partner.configured && partner.requiredEnvVars.length > 0;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  className={`module-row ${enabled ? "enabled" : ""}`}
                  onClick={() => toggleModule("challenger", mod.id)}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span className="choice-title" style={{ fontSize: 13.5 }}>
                        {mod.name}
                      </span>
                      <span className={enabled ? "badge badge-emerald mono" : "badge mono"} style={{ fontSize: 10 }}>
                        {enabled ? "ON" : "OFF"}
                      </span>
                    </div>
                    <div className="choice-body" style={{ fontSize: 12, marginTop: 4 }}>
                      {mod.effectSummary}
                    </div>
                    {mod.partnerId && (
                      <div style={{ marginTop: 8 }}>
                        <span className={needsKey ? "badge badge-amber" : "badge badge-emerald"}>
                          {partner?.name ?? mod.partnerId} · {needsKey ? "key unset" : "live"}
                        </span>
                      </div>
                    )}
                  </div>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              );
            })}
          </div>

          <div className="wizard-footer">
            <button type="button" className="btn btn-lg" onClick={() => setStep(3)}>
              <ArrowLeft size={15} /> Back
            </button>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={launching}
              onClick={handleLaunchLive}
            >
              <Play size={14} /> {launching ? "Provisioning Sandboxes..." : "Run Comparison"}
            </button>
          </div>
        </main>
      )}

      {/* STEP 5: PURE COMPARISON SCREEN ONLY */}
      {step === 5 && (
        <main className="compare-stage">
          <div className="compare-header">
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: 19, fontWeight: 700, letterSpacing: "-0.02em" }}>
                  {liveState?.experiment.title ?? "Live Comparison"}
                </h1>
                {liveState?.experiment.runMode === "replay" && (
                  <span className="badge badge-amber">RECORDED REPLAY</span>
                )}
                {multiVarWarning && (
                  <span className="badge badge-amber">
                    <AlertTriangle size={11} /> Multi-variable
                  </span>
                )}
              </div>
              <div className="diff-chips" style={{ marginTop: 8 }}>
                {displayedDiff.map((item) => (
                  <span key={item.field} className="diff-chip mono">
                    <strong>{item.field}:</strong> {item.baselineValue} → {item.challengerValue}
                  </span>
                ))}
                {liveState?.experiment.orchestratorNote && (
                  <span style={{ fontSize: 12, color: "var(--text-secondary)", marginLeft: 4 }}>
                    {liveState.experiment.orchestratorNote}
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {isRunning && (
                <button type="button" className="btn btn-danger" onClick={handleCancel}>
                  <Square size={12} /> Cancel
                </button>
              )}
              <button type="button" className="btn" onClick={handleExport}>
                <Code2 size={13} /> Export Harness
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setStep(1)}
              >
                <Plus size={13} /> New Comparison
              </button>
            </div>
          </div>

          {/* TOP EXPANDABLE TOGGLE: Tool Calls & Live Trace Comparison (collapsed by default with light-blur peek) */}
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
                {showToolComparison ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                <Terminal size={15} />
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  Tool Calls &amp; Live Trace Comparison
                </span>
                <span className="badge mono">
                  {showToolComparison ? "Collapse" : "Expand"}
                </span>
              </div>

              <div className="diff-chips mono" style={{ fontSize: 11.5 }}>
                <span className="badge">
                  H1: {liveState?.baselineRun?.metrics.toolCalls ?? 0} tools ·{" "}
                  {liveState?.baselineRun?.metrics.estimatedCostUsd != null
                    ? `$${liveState.baselineRun.metrics.estimatedCostUsd.toFixed(4)}`
                    : "N/A"}
                </span>
                <span className="badge badge-cyan">
                  H2: {liveState?.challengerRun?.metrics.toolCalls ?? 0} tools ·{" "}
                  {liveState?.challengerRun?.metrics.estimatedCostUsd != null
                    ? `$${liveState.challengerRun.metrics.estimatedCostUsd.toFixed(4)}`
                    : "N/A"}
                </span>
              </div>
            </button>

            {showToolComparison ? (
              <div className="arena-grid" style={{ marginTop: 14 }}>
                <RunLane
                  role="baseline"
                  run={(liveState?.baselineRun as LiveRunDoc | null) ?? null}
                  events={(liveState?.baselineEvents as LiveEventDoc[]) ?? []}
                  placeholderTitle={baseline.name}
                  placeholderModules={baseline.enabledModules}
                />
                <RunLane
                  role="challenger"
                  run={(liveState?.challengerRun as LiveRunDoc | null) ?? null}
                  events={(liveState?.challengerEvents as LiveEventDoc[]) ?? []}
                  placeholderTitle={challenger.name}
                  placeholderModules={challenger.enabledModules}
                />
              </div>
            ) : (
              <div
                role="button"
                tabIndex={0}
                className="trace-peek-wrap"
                onClick={() => setShowToolComparison(true)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setShowToolComparison(true);
                  }
                }}
                aria-label="Expand live tool calls and trace comparison"
              >
                <div className="trace-peek-content" aria-hidden="true">
                  <div className="arena-grid">
                    {(
                      [
                        {
                          label: "H1 · BASELINE",
                          run: (liveState?.baselineRun as LiveRunDoc | null) ?? null,
                          events: (liveState?.baselineEvents as LiveEventDoc[]) ?? [],
                        },
                        {
                          label: "H2 · CHALLENGER",
                          run: (liveState?.challengerRun as LiveRunDoc | null) ?? null,
                          events: (liveState?.challengerEvents as LiveEventDoc[]) ?? [],
                        },
                      ] as const
                    ).map((lane) => {
                      const recent = lane.events.slice(-2);
                      return (
                        <div key={lane.label} className="trace-peek-lane">
                          <div className="trace-peek-metrics mono">
                            <span>{lane.label}</span>
                            <span>{lane.run?.metrics.modelCalls ?? 0} model calls</span>
                            <span>{lane.run?.metrics.toolCalls ?? 0} tool calls</span>
                            <span>
                              {lane.run?.metrics.inputTokens != null
                                ? `${lane.run.metrics.inputTokens.toLocaleString()} in`
                                : "—"}
                            </span>
                            <span>
                              {lane.run?.metrics.estimatedCostUsd != null
                                ? `$${lane.run.metrics.estimatedCostUsd.toFixed(4)}`
                                : "N/A"}
                            </span>
                          </div>
                          <div className="trace-peek-events">
                            {recent.length > 0 ? (
                              recent.map((ev) => (
                                <div key={ev._id} className="trace-peek-row mono">
                                  <span className="trace-peek-title">{ev.title}</span>
                                  <span className="trace-peek-detail">
                                    {ev.detail.slice(0, 90)}
                                  </span>
                                </div>
                              ))
                            ) : (
                              <>
                                <div className="trace-peek-row mono">
                                  <span className="trace-peek-title">
                                    {isRunning ? "Streaming agent tool calls..." : "Tool trace ready"}
                                  </span>
                                  <span className="trace-peek-detail">
                                    Model calls, bash output, file edits, and verification events
                                  </span>
                                </div>
                                <div className="trace-peek-row mono">
                                  <span className="trace-peek-title">
                                    {lane.run?.status ?? "idle"}
                                  </span>
                                  <span className="trace-peek-detail">
                                    {lane.run?.modelLabel ?? "Pi agent runtime"}
                                  </span>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="trace-peek-overlay">
                  <span className="trace-peek-cta">
                    {isRunning && <span className="live-dot" />}
                    <ChevronDown size={13} />
                    <span>
                      Show live tool calls &amp; traces (
                      {(liveState?.baselineEvents?.length ?? 0) +
                        (liveState?.challengerEvents?.length ?? 0)}{" "}
                      events)
                    </span>
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* SIDE-BY-SIDE LIVE UI & SANDBOX DIFF */}
          <SideBySideUiPreview
            key={activeExperimentId ?? "none"}
            taskSlug={liveState?.experiment.taskSlug ?? selectedTaskSlug}
            baselineRun={(liveState?.baselineRun as LiveRunDoc | null) ?? null}
            challengerRun={(liveState?.challengerRun as LiveRunDoc | null) ?? null}
            baselineEvents={(liveState?.baselineEvents as LiveEventDoc[]) ?? []}
            challengerEvents={(liveState?.challengerEvents as LiveEventDoc[]) ?? []}
          />
        </main>
      )}

      {/* History Modal */}
      {showHistory && (
        <div className="modal-backdrop" onClick={() => setShowHistory(false)}>
          <div className="modal-box" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16 }}>Experiment History</h3>
                <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--text-secondary)" }}>
                  Select any past Convex-recorded experiment to inspect its side-by-side comparison.
                </p>
              </div>
              <button type="button" className="btn" onClick={() => setShowHistory(false)}>
                <X size={14} /> Close
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {!recentExperiments || recentExperiments.length === 0 ? (
                <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
                  No experiments recorded yet.
                </div>
              ) : (
                recentExperiments.map((exp) => {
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
                      className={`choice-card ${exp._id === activeExperimentId ? "selected" : ""}`}
                      style={{ padding: 14 }}
                      onClick={() => {
                        setSelectedExperimentId(exp._id);
                        setShowToolComparison(false);
                        setShowHistory(false);
                        setStep(5);
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, width: "100%" }}>
                        <span className="choice-title" style={{ fontSize: 13.5 }}>{exp.title}</span>
                        <span className="badge mono">{exp.status}</span>
                      </div>
                      <div className="mono" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                        H1: {bScore} · H2: {cScore} · {exp.sandboxBackend}
                        {exp.runMode === "replay" ? " · REPLAY" : ""}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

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
