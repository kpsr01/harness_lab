"use client";

import { GitFork, Sliders } from "lucide-react";
import { MODULE_LIST } from "@/lib/modules/registry";
import type {
  HarnessConfig,
  ModelProvider,
  ModuleId,
  PartnerReadiness,
} from "@/lib/types/harness";

const PROVIDER_MODELS: Record<ModelProvider, string[]> = {
  anthropic: ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"],
  openai: ["gpt-5.2", "gpt-5.2-mini", "o3-mini"],
  google: ["gemini-2.5-pro", "gemini-2.5-flash"],
  "openai-compatible": ["custom-model"],
};

export function HarnessBuilder({
  baseline,
  challenger,
  partners,
  onChangeBaseline,
  onChangeChallenger,
  onForkBaseline,
}: {
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  partners: PartnerReadiness[];
  onChangeBaseline: (next: HarnessConfig) => void;
  onChangeChallenger: (next: HarnessConfig) => void;
  onForkBaseline: () => void;
}) {
  const partnerMap = new Map(partners.map((p) => [p.id, p]));

  const toggleChallengerModule = (id: ModuleId) => {
    const exists = challenger.enabledModules.includes(id);
    const nextModules = exists
      ? challenger.enabledModules.filter((m) => m !== id)
      : [...challenger.enabledModules, id];
    const nextMode = nextModules.includes("parallel_tools")
      ? "parallel"
      : "sequential";
    onChangeChallenger({
      ...challenger,
      version: challenger.version + 1,
      toolExecutionMode: nextMode,
      enabledModules: nextModules,
    });
  };

  const updateSharedProvider = (provider: ModelProvider) => {
    const defaultModel = PROVIDER_MODELS[provider][0];
    onChangeBaseline({
      ...baseline,
      model: { ...baseline.model, provider, modelId: defaultModel },
    });
    onChangeChallenger({
      ...challenger,
      model: { ...challenger.model, provider, modelId: defaultModel },
    });
  };

  const updateSharedModelId = (modelId: string) => {
    onChangeBaseline({
      ...baseline,
      model: { ...baseline.model, modelId },
    });
    onChangeChallenger({
      ...challenger,
      model: { ...challenger.model, modelId },
    });
  };

  return (
    <section className="panel-card">
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Sliders size={16} color="var(--accent-cyan)" />
          <h2 style={{ margin: 0, fontSize: 15 }}>Visual Harness Builder</h2>
          <span className="badge">Baseline stays clean (4 Pi tools · sequential)</span>
        </div>

        <div className="controls-row">
          <label style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Shared Model:
          </label>
          <select
            className="select-input mono"
            value={baseline.model.provider}
            onChange={(e) => updateSharedProvider(e.target.value as ModelProvider)}
          >
            <option value="anthropic">anthropic</option>
            <option value="openai">openai</option>
            <option value="google">google</option>
          </select>
          <select
            className="select-input mono"
            value={baseline.model.modelId}
            onChange={(e) => updateSharedModelId(e.target.value)}
          >
            {PROVIDER_MODELS[baseline.model.provider].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <button type="button" className="btn" onClick={onForkBaseline}>
            <GitFork size={13} /> Reset / Fork Baseline → Challenger
          </button>
        </div>
      </div>

      <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--text-secondary)" }}>
        Toggle individual modules on the <strong>Challenger</strong> harness. Both agents share identical starting snapshots, sandbox permissions, and budgets (
        <span className="mono">
          {baseline.budgets.maxTurns} turns · {baseline.budgets.maxToolCalls} tool calls ·{" "}
          {Math.round(baseline.budgets.timeoutMs / 1000)}s timeout
        </span>
        ).
      </p>

      <div className="module-grid">
        {MODULE_LIST.map((mod) => {
          const enabled = challenger.enabledModules.includes(mod.id);
          const partner = mod.partnerId ? partnerMap.get(mod.partnerId) : undefined;
          const missingKey = partner && !partner.configured && partner.requiredEnvVars.length > 0;
          return (
            <button
              key={mod.id}
              type="button"
              className={`module-card ${enabled ? "enabled" : ""}`}
              onClick={() => toggleChallengerModule(mod.id)}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <strong style={{ fontSize: 13 }}>{mod.name}</strong>
                <span className={enabled ? "badge badge-cyan" : "badge"}>
                  {enabled ? "ON" : "OFF"}
                </span>
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: "var(--text-secondary)",
                  marginTop: 6,
                  lineHeight: 1.45,
                }}
              >
                {mod.description}
              </div>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: 6,
                  marginTop: 10,
                }}
              >
                <span className="badge">{mod.category}</span>
                {mod.partnerId && (
                  <span className={missingKey ? "badge badge-amber" : "badge badge-emerald"}>
                    {partner?.name ?? mod.partnerId}: {missingKey ? "needs key" : "ready"}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
