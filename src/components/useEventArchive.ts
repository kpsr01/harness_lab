"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConvex } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import type { EventLike } from "@/lib/trace/lane";

export interface LiveEventDoc extends EventLike { _id: string }

type Role = "baseline" | "challenger";
type EventWindow = { hasOlder: boolean; oldestSeq: number | null; newestSeq: number | null };
type ArchiveSource = {
  baselineEvents: readonly LiveEventDoc[];
  challengerEvents: readonly LiveEventDoc[];
  baselineEventWindow?: EventWindow;
  challengerEventWindow?: EventWindow;
};
type Archive = {
  scope: string;
  baseline: LiveEventDoc[];
  challenger: LiveEventDoc[];
  oldestComplete: Partial<Record<Role, boolean>>;
};
const ROLES: Role[] = ["baseline", "challenger"];
const MAX_EVENTS = 1600;

export function mergeTraceEvents(...sets: ReadonlyArray<readonly LiveEventDoc[]>): LiveEventDoc[] {
  const unique = new Map<string, LiveEventDoc>();
  for (const items of sets) for (const event of items) unique.set(event._id, event);
  return Array.from(unique.values()).sort((a,b) => a.seq-b.seq || a.timestamp-b.timestamp).slice(-MAX_EVENTS);
}
function empty(scope: string): Archive {
  return {scope, baseline: [], challenger: [], oldestComplete: {}};
}

export function useEventArchive(params: {experimentId: Id<"experiments"> | null; readToken?: string; state: ArchiveSource | null | undefined}) {
  const convex = useConvex();
  const scope = `${params.experimentId ?? ""}:${params.readToken ?? ""}`;
  const generation = useRef(scope);
  generation.current = scope;
  const [archive, setArchive] = useState<Archive>(() => empty(scope));
  const [loadingScope, setLoadingScope] = useState<string | null>(null);
  const [errorState, setError] = useState<{scope:string; message:string} | null>(null);
  const current = archive.scope === scope ? archive : empty(scope);
  const baselineLatest = params.state?.baselineEvents ?? [];
  const challengerLatest = params.state?.challengerEvents ?? [];
  // Guard against showing a previous private run while a different route loads.
  const baselineEvents = params.state ? mergeTraceEvents(current.baseline, baselineLatest) : [];
  const challengerEvents = params.state ? mergeTraceEvents(current.challenger, challengerLatest) : [];

  useEffect(() => {
    setArchive(prev => {
      const base = prev.scope === scope ? prev : empty(scope);
      if (!params.state) return base;
      const baseline = mergeTraceEvents(base.baseline, params.state.baselineEvents);
      const challenger = mergeTraceEvents(base.challenger, params.state.challengerEvents);
      const oldestComplete = {...base.oldestComplete};
      if (params.state.baselineEventWindow?.hasOlder === false) oldestComplete.baseline = true;
      if (params.state.challengerEventWindow?.hasOlder === false) oldestComplete.challenger = true;
      if (baseline.length === MAX_EVENTS) delete oldestComplete.baseline;
      if (challenger.length === MAX_EVENTS) delete oldestComplete.challenger;
      return {scope, baseline, challenger, oldestComplete};
    });
  }, [scope, params.state?.baselineEvents, params.state?.challengerEvents, params.state?.baselineEventWindow?.hasOlder, params.state?.challengerEventWindow?.hasOlder]);

  const earlierByRole: Record<Role, boolean> = {
    baseline: Boolean(params.state?.baselineEventWindow?.hasOlder && !current.oldestComplete.baseline && baselineEvents.length < MAX_EVENTS),
    challenger: Boolean(params.state?.challengerEventWindow?.hasOlder && !current.oldestComplete.challenger && challengerEvents.length < MAX_EVENTS),
  };
  const loadOlder = useCallback(async () => {
    if (!params.experimentId || loadingScope === scope || !params.state) return;
    const id = params.experimentId;
    setLoadingScope(scope);
    setError(null);
    try {
      const results = await Promise.all(ROLES.filter(role => earlierByRole[role]).map(async role => {
        const combined = role === "baseline" ? baselineEvents : challengerEvents;
        const beforeSeq = combined[0]?.seq;
        if (beforeSeq === undefined) return null;
        const page = await convex.query(api.experiments.getExperimentEventsPage, {
          experimentId:id, role, beforeSeq, limit:100,
          ...(params.readToken ? {readToken:params.readToken} : {}),
        });
        if (!page) throw new Error("This experiment is no longer accessible.");
        return {role, page};
      }));
      if (generation.current !== scope) return;
      setArchive(prev => {
        const next = prev.scope === scope ? {...prev, oldestComplete:{...prev.oldestComplete}} : empty(scope);
        for (const result of results) if (result) {
          next[result.role] = mergeTraceEvents(next[result.role], result.role === "baseline" ? baselineEvents : challengerEvents, result.page.events);
          if (!result.page.hasOlder) next.oldestComplete[result.role] = true;
        }
        return next;
      });
    } catch {
      if (generation.current === scope) setError({scope,message:"Earlier events could not be loaded. Try again."});
    } finally {
      setLoadingScope(prev => prev === scope ? null : prev);
    }
  }, [convex, params.experimentId, params.readToken, params.state, scope, loadingScope, earlierByRole.baseline, earlierByRole.challenger, baselineEvents, challengerEvents]);
  return {
    baselineEvents, challengerEvents, hasOlder: earlierByRole.baseline || earlierByRole.challenger,
    loading: loadingScope === scope, error: errorState?.scope === scope ? errorState.message : null,
    capped: baselineEvents.length >= MAX_EVENTS || challengerEvents.length >= MAX_EVENTS,
    loadOlder,
  };
}
