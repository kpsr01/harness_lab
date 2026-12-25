"use client";

import { useState } from "react";
import { MAIN_TASKS, MAIN_TOOLS, TASKS, TOOLS, taskName } from "@/lib/copy";
import { MODULE_LIST, PROVIDER_MODELS } from "@/lib/modules/registry";
import { createPair, TEST_BUDGETS, TEST_MODEL } from "@/lib/modules/examples";
import type { CustomTaskInput, HarnessConfig, MemoryMode, ModelProvider, ModuleId, ThinkingLevel } from "@/lib/types/harness";

export interface LaunchPlan {
  taskSlug: string;
  customTask?: CustomTaskInput;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  memoryMode: MemoryMode;
  publishDemo: boolean;
  providerKeys?: { openai?: string; google?: string };
  repeat: number;
}
interface AgentSetup { model: string; thinking: ThinkingLevel; tools: ModuleId[] }

/** A job that shows off the tool, used until the visitor picks one. */
const NATURAL_JOB: Partial<Record<ModuleId, string>> = {
  firecrawl_docs: "firecrawl-buildbreak-spec", anchor_browser: "checkout-release-audit", supermemory: "react-kanban-memory-followup",
};
const PROVIDERS = ["anthropic", "openai", "google"] as const;
const providerOf = (model: string) => PROVIDERS.find(id => PROVIDER_MODELS[id].some(item => item.id === model)) ?? "anthropic";
const PROVIDER_NAME = { anthropic: "Anthropic", openai: "OpenAI", google: "Gemini" } as const;

function Models({ value, onChange, id, label }: { value: string; onChange: (value: string) => void; id: string; label: string }) {
  return <select id={id} aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
    {PROVIDERS.map(provider => <optgroup key={provider} label={PROVIDER_NAME[provider]}>
      {PROVIDER_MODELS[provider].map(model => <option key={model.id} value={model.id}>{model.label}</option>)}
    </optgroup>)}
  </select>;
}

export function Builder({ busy, sessionReady, toolReady, providerReady, error, onLaunch }: {
  busy: boolean; sessionReady: boolean; toolReady: (id: ModuleId) => boolean; providerReady: (id: ModelProvider) => boolean;
  error: string | null; onLaunch: (plan: LaunchPlan) => void;
}) {
  const [task, setTask] = useState("react-kanban-bugfix");
  const [taskTouched, setTaskTouched] = useState(false);
  const [a, setA] = useState<AgentSetup>({ model: TEST_MODEL.modelId, thinking: "off", tools: [] });
  const [b, setB] = useState<AgentSetup>({ model: TEST_MODEL.modelId, thinking: "off", tools: ["verification_loop"] });
  const [more, setMore] = useState(false);
  const [keys, setKeys] = useState({ openai: "", google: "" });
  const [minutes, setMinutes] = useState(TEST_BUDGETS.timeoutMs / 60_000);
  const [spend, setSpend] = useState<number>(TEST_BUDGETS.maxCostUsd);
  const [repeat, setRepeat] = useState(1);
  const [publish, setPublish] = useState(false);
  const [custom, setCustom] = useState({ instructions: "", repo: "", commit: "", check: "" });

  const sameModel = a.model === b.model;
  const simple = a.tools.length === 0 && b.tools.length === 1 && sameModel;
  const providers = [...new Set([providerOf(a.model), providerOf(b.model)])];
  const keyFor = (provider: ModelProvider) => provider === "openai" || provider === "google" ? keys[provider].trim() : "";
  const missing = providers.filter(provider => !providerReady(provider) && !/^[\w.-]{20,512}$/.test(keyFor(provider)));
  const blocked = [...a.tools, ...b.tools].find(tool => !toolReady(tool));
  const repoReady = !custom.repo.trim() || (/^[\w.-]+\/[\w.-]+$/.test(custom.repo.trim()) && /^[a-f0-9]{40}$/i.test(custom.commit.trim()));
  const customReady = task !== "custom" || (custom.instructions.trim().length > 0 && repoReady);
  const problem = missing.length ? `Add your ${PROVIDER_NAME[missing[0] as keyof typeof PROVIDER_NAME]} API key to use that model.`
    : blocked ? `${TOOLS[blocked].name} isn’t available right now. Pick another tool.`
    : task === "custom" && !custom.instructions.trim() ? "Describe the job first."
    : !repoReady ? "Use owner/repo and the full 40-character commit."
    : null;

  const chooseTool = (tool: ModuleId) => {
    setB(current => ({ ...current, tools: [tool] }));
    if (!taskTouched) setTask(NATURAL_JOB[tool] ?? "react-kanban-bugfix");
  };
  const flip = (which: "a" | "b", tool: ModuleId) => (which === "a" ? setA : setB)(current => ({
    ...current, tools: current.tools.includes(tool) ? current.tools.filter(id => id !== tool) : [...current.tools, tool],
  }));

  const launch = () => {
    const build = (setup: AgentSetup, side: "baseline" | "challenger"): HarnessConfig => {
      const options: HarnessConfig["moduleOptions"] = task === "checkout-release-audit" ? { anchor_browser: { inspectionMode: 1, viewportWidth: 360, viewportHeight: 844 } } : {};
      const made = createPair(setup.tools, options).challenger;
      return {
        ...made, name: side === "baseline" ? "Agent A" : "Agent B", slug: side === "baseline" ? "agent-a" : "agent-b",
        model: { ...TEST_MODEL, provider: providerOf(setup.model), modelId: setup.model, thinkingLevel: setup.thinking },
        budgets: { ...TEST_BUDGETS, timeoutMs: Math.round(minutes * 60_000), maxCostUsd: spend },
      };
    };
    const used = { openai: providers.includes("openai") && keys.openai.trim() || undefined, google: providers.includes("google") && keys.google.trim() || undefined };
    onLaunch({
      taskSlug: task, baseline: build(a, "baseline"), challenger: build(b, "challenger"), repeat,
      memoryMode: task === "react-kanban-memory-followup" && [...a.tools, ...b.tools].includes("supermemory") ? "warm" : "cold",
      publishDemo: publish && task !== "custom",
      ...(used.openai || used.google ? { providerKeys: used } : {}),
      ...(task === "custom" ? { customTask: {
        title: custom.instructions.trim().split("\n")[0].slice(0, 80), instructions: custom.instructions.trim(),
        ...(custom.repo.trim() ? { githubRepo: { repository: custom.repo.trim(), commitSha: custom.commit.trim() } } : {}),
        ...(custom.check.trim() ? { verifyCommand: custom.check.trim() } : {}),
      } } : {}),
    });
  };

  return <section className="builder" id="build" aria-labelledby="build-title">
    <h2 id="build-title">Try your own</h2>
    <p className="sentence">
      Ask {sameModel ? <Models id="model" label="Model" value={a.model} onChange={model => { setA(s => ({ ...s, model })); setB(s => ({ ...s, model })); }} /> : <button type="button" className="chip" onClick={() => setMore(true)}>two different models</button>} to{" "}
      <select aria-label="Job" value={task} onChange={event => { setTask(event.target.value); setTaskTouched(true); }}>
        {MAIN_TASKS.map(slug => <option key={slug} value={slug}>{taskName(slug).charAt(0).toLowerCase() + taskName(slug).slice(1)}</option>)}
        <option value="custom">do a job of my own</option>
      </select>. Give one copy{" "}
      {simple || (b.tools.length === 0 && a.tools.length === 0 && sameModel) ? <select aria-label="Extra tool" value={b.tools[0] ?? ""} onChange={event => chooseTool(event.target.value as ModuleId)}>
        {b.tools.length === 0 && <option value="">nothing extra</option>}
        {[...MAIN_TOOLS, ...(b.tools[0] && !MAIN_TOOLS.includes(b.tools[0]) ? [b.tools[0]] : [])].map(id => <option key={id} value={id} disabled={!toolReady(id)}>{TOOLS[id].inline}</option>)}
      </select> : <button type="button" className="chip" onClick={() => setMore(true)}>a different setup</button>}.
    </p>

    {task === "custom" && <div className="custom">
      <label className="wide">What should they do?<textarea rows={4} value={custom.instructions} onChange={event => setCustom({ ...custom, instructions: event.target.value })} placeholder="Build a pricing calculator in index.html with a monthly and yearly toggle." /></label>
      <label>Public GitHub repo <em>optional</em><input value={custom.repo} onChange={event => setCustom({ ...custom, repo: event.target.value })} placeholder="owner/repo" autoComplete="off" /></label>
      <label>Commit<input value={custom.commit} disabled={!custom.repo.trim()} onChange={event => setCustom({ ...custom, commit: event.target.value })} placeholder="Full 40-character SHA" autoComplete="off" spellCheck={false} /></label>
      <label className="wide">Command that checks the result <em>optional</em><input value={custom.check} onChange={event => setCustom({ ...custom, check: event.target.value })} placeholder="npm test" autoComplete="off" /></label>
      {!custom.check.trim() && <p className="wide hint">Without a command, you’ll see what each agent built but not a score.</p>}
    </div>}

    {providers.filter(provider => !providerReady(provider)).map(provider => (provider === "openai" || provider === "google") && <label className="key" key={provider}>
      Your {PROVIDER_NAME[provider]} API key
      <input type="password" autoComplete="new-password" spellCheck={false} maxLength={512} value={keys[provider]} onChange={event => setKeys({ ...keys, [provider]: event.target.value })} />
      <small>Used for this test only. We never store it.</small>
    </label>)}

    <div className="builder-go">
      <button type="button" className="button primary" disabled={busy || !sessionReady || !!problem || !customReady} onClick={launch}>{busy ? "Starting…" : repeat > 1 ? `Run the test ${repeat} times` : "Run the test"}</button>
      <button type="button" className="link" aria-expanded={more} aria-controls="more-settings" onClick={() => setMore(value => !value)}>{more ? "Fewer settings" : "More settings"}</button>
      <p role="status">{error ?? (sessionReady ? problem ?? "Free to try, no sign-in." : "Getting ready…")}</p>
    </div>

    {more && <div className="settings" id="more-settings">
      <table>
        <thead><tr><th scope="col">Tools</th><th scope="col">Agent A</th><th scope="col">Agent B</th></tr></thead>
        <tbody>
          {[...MAIN_TOOLS, ...MODULE_LIST.map(module => module.id).filter(id => !MAIN_TOOLS.includes(id))].map(id => <tr key={id}>
            <th scope="row">{TOOLS[id].name}<small>{TOOLS[id].does}</small></th>
            {(["a", "b"] as const).map(which => <td key={which}><input type="checkbox" aria-label={`Agent ${which.toUpperCase()}: ${TOOLS[id].name}`} checked={(which === "a" ? a : b).tools.includes(id)} disabled={!toolReady(id) && !(which === "a" ? a : b).tools.includes(id)} onChange={() => flip(which, id)} /></td>)}
          </tr>)}
        </tbody>
      </table>
      <div className="settings-side">
        {([["A", a, setA], ["B", b, setB]] as const).map(([name, setup, set]) => <fieldset key={name}><legend>Agent {name}</legend>
          <label>Model<Models id={`model-${name}`} label={`Agent ${name} model`} value={setup.model} onChange={model => set(s => ({ ...s, model }))} /></label>
          <label>Thinking<select value={setup.thinking} onChange={event => set(s => ({ ...s, thinking: event.target.value as ThinkingLevel }))}><option value="off">Off</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
        </fieldset>)}
        <fieldset><legend>Limits for each agent</legend>
          <label>Time<select value={minutes} onChange={event => setMinutes(Number(event.target.value))}><option value={1}>1 minute</option><option value={2}>2 minutes</option><option value={3} disabled={task === "react-kanban-bugfix"}>3 minutes</option></select></label>
          <label>Model cost<select value={spend} onChange={event => setSpend(Number(event.target.value))}><option value={0.1}>$0.10</option><option value={0.5}>$0.50</option><option value={1.5}>$1.50</option></select></label>
        </fieldset>
        <label className="tick"><input type="checkbox" checked={repeat === 3} onChange={event => setRepeat(event.target.checked ? 3 : 1)} /> Run it 3 times, because one run can be luck</label>
        <label className="tick"><input type="checkbox" disabled={task === "custom"} checked={publish && task !== "custom"} onChange={event => setPublish(event.target.checked)} /> Add it to the public results</label>
      </div>
    </div>}
  </section>;
}
