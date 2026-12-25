"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Builder, type LaunchPlan } from "./Builder";
import { Results } from "./Results";
import { RunView, type Settled } from "./RunView";
import { Showcase, type Recording } from "./Showcase";
import { Tune, type Study } from "./Tune";
import { createExample, type ExampleId } from "@/lib/modules/examples";
import { MODULE_REGISTRY } from "@/lib/modules/registry";
import { taskName } from "@/lib/copy";
import type { ModelProvider, ModuleId, PartnerReadiness } from "@/lib/types/harness";

const REPO = "https://github.com/kpsr01/harness_lab";
export type View = { at: "home" } | { at: "run"; id: string } | { at: "tune"; id?: string };
interface OwnRun { id: string; label: string }
interface Series { plan: LaunchPlan; total: number; done: Settled[] }

const read = (key: string) => { try { return sessionStorage.getItem(key) ?? undefined; } catch { return undefined; } };
const keep = (key: string, value: string) => { try { sessionStorage.setItem(key, value); } catch { /* storage is off, the run stays open in this tab */ } };

function viewFromUrl(): View {
  const query = new URLSearchParams(window.location.search);
  const run = query.get("experiment");
  if (run) return { at: "run", id: run };
  if (query.has("evolution")) return { at: "tune", id: query.get("evolution") || undefined };
  return { at: "home" };
}
const urlOf = (view: View) => view.at === "run" ? `/?experiment=${encodeURIComponent(view.id)}` : view.at === "tune" ? `/?evolution${view.id ? `=${encodeURIComponent(view.id)}` : ""}` : "/";

export function App({ recordings, initialView }: { recordings: Record<string, Recording | undefined>; initialView: View }) {
  const [view, setView] = useState<View>(initialView);
  const [partners, setPartners] = useState<PartnerReadiness[]>([]);
  const [providers, setProviders] = useState<Partial<Record<ModelProvider, { configured: boolean }>>>({});
  const [sessionReady, setSessionReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [series, setSeries] = useState<Series | null>(null);
  const [own, setOwn] = useState<OwnRun[]>([]);
  const rows = useQuery(api.experiments.listRecentExperiments, view.at === "home" ? { limit: 50 } : "skip");
  const studies = useQuery(api.evolution.publicList, view.at === "tune" ? {} : "skip");

  useEffect(() => {
    const sync = () => setView(viewFromUrl());
    sync();
    window.addEventListener("popstate", sync);
    try { setOwn(JSON.parse(sessionStorage.getItem("harness-private-history") ?? "[]")); } catch { /* no earlier runs */ }
    void fetch("/api/readiness").then(response => response.json()).then(data => { setPartners(data.partners ?? []); setProviders(data.providers ?? {}); }).catch(() => setError("Live runs aren’t reachable right now. The recorded ones still work."));
    void fetch("/api/session", { cache: "no-store" }).then(response => response.json()).then(data => setSessionReady(Boolean(data.workerConfigured && (data.authenticated || data.guestReady)))).catch(() => {});
    return () => window.removeEventListener("popstate", sync);
  }, []);

  const go = useCallback((next: View, anchor?: string) => {
    setView(next);
    setError(null);
    window.history.pushState(null, "", urlOf(next));
    if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: "start" }), 30);
    else window.scrollTo(0, 0);
  }, []);
  const openRun = useCallback((id: string, readToken?: string) => {
    if (readToken) keep(`harness-read:${id}`, readToken);
    setSeries(null);
    go({ at: "run", id });
  }, [go]);

  const configured = (id: string) => partners.some(partner => partner.id === id && partner.configured);
  const toolReady = (id: ModuleId) => { const partner = MODULE_REGISTRY[id].partnerId; return !partner || configured(partner); };
  const canRun = sessionReady && configured("daytona");

  const launch = useCallback(async (plan: LaunchPlan, done: Settled[] = []) => {
    setBusy(true); setError(null);
    try {
      const { repeat, ...request } = plan;
      const response = await fetch("/api/experiments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "live", sandboxBackend: "daytona", ...request }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "The test couldn’t start.");
      if (data.privateReadToken) keep(`harness-read:${data.experimentId}`, data.privateReadToken);
      if (data.manageToken) keep(`harness-manage:${data.experimentId}`, data.manageToken);
      setOwn(list => {
        const next = [{ id: data.experimentId, label: plan.customTask?.title ?? taskName(plan.taskSlug) }, ...list].slice(0, 20);
        keep("harness-private-history", JSON.stringify(next));
        return next;
      });
      setSeries({ plan, total: repeat, done });
      setView({ at: "run", id: data.experimentId });
      window.history.pushState(null, "", urlOf({ at: "run", id: data.experimentId }));
      window.scrollTo(0, 0);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The test couldn’t start."); }
    finally { setBusy(false); }
  }, []);
  const runExample = (id: ExampleId) => {
    const example = createExample(id);
    void launch({ taskSlug: example.task, baseline: example.baseline, challenger: example.challenger, memoryMode: example.memoryMode, publishDemo: false, repeat: 1 });
  };
  const settled = useCallback((result: Settled) => {
    if (!series) return;
    const done = [...series.done, result];
    setSeries({ ...series, done });
    // An ungraded run ends the series. Repeating a broken setup only spends money.
    if (done.length < series.total && result.a.grade && result.b.grade) void launch(series.plan, done);
  }, [series, launch]);

  return <>
    <header className="top">
      <a className="brand" href="/" onClick={event => { event.preventDefault(); go({ at: "home" }); }}>
        <svg viewBox="0 0 34 24" width="34" height="24" aria-hidden="true"><path d="M1 5h7c5 0 5-3 9-3s4 3 9 3h7M1 19h7c5 0 5 3 9 3s4-3 9-3h7" /><circle cx="17" cy="12" r="5" /></svg>
        Harness Lab
      </a>
      <nav aria-label="Main">
        <button type="button" onClick={() => go({ at: "home" }, "build")}>Try your own</button>
        <button type="button" aria-current={view.at === "tune" ? "page" : undefined} onClick={() => go({ at: "tune" })}>Auto-tune</button>
        <button type="button" onClick={() => go({ at: "home" }, "results")}>All results</button>
      </nav>
    </header>
    {view.at === "home" ? <main className="page home">
      <Showcase recordings={recordings} busy={busy} ready={id => canRun && toolReady(createExample(id).challenger.enabledModules[0])} onRun={runExample} onOpen={openRun} onBuild={() => document.getElementById("build")?.scrollIntoView({ behavior: "smooth" })} />
      <Builder busy={busy} sessionReady={canRun} toolReady={toolReady} providerReady={id => Boolean(providers[id]?.configured)} error={error} onLaunch={plan => void launch(plan)} />
      <Results rows={rows} own={own} onOpen={openRun} />
    </main> : view.at === "tune" ? <Tune key={view.id ?? "new"} studyId={view.id} published={studies as Study[] | undefined} sessionReady={canRun} serverModel={Boolean(providers.anthropic?.configured)} toolReady={toolReady} onNavigate={id => go({ at: "tune", id })} onOpen={openRun} />
      : <>
        {error && <p className="problem" role="alert">{error}</p>}
        <RunView key={view.id} id={view.id} readToken={read(`harness-read:${view.id}`)} manageToken={read(`harness-manage:${view.id}`)} series={series} onSettled={settled} onHome={() => go({ at: "home" })}
          onAgain={setup => void launch({ ...setup, publishDemo: false, repeat: 1 })} />
      </>}
    <footer className="foot">
      <p>The agents are built on Pi. Convex records every run and streams it here, Daytona gives each agent its own machine, and Mastra runs them as a pair. Firecrawl, Anchor Browser and Supermemory are the tools on test.</p>
      <p><a href={`${REPO}/blob/main/docs/JUDGE_EVIDENCE.md`}>How we test</a><a href={REPO}>Source on GitHub</a></p>
    </footer>
  </>;
}
