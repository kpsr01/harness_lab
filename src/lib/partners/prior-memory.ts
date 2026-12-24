/** Authorization and provenance policy for transferring memory between coding runs. */
export type PriorLaneMemory = { namespace: string; runId: string; experimentId: string };
export type PriorMemoryLanes = Partial<Record<"baseline" | "challenger", PriorLaneMemory>>;

interface PriorRunState {
  _id: string;
  status: string;
  enabledModules: readonly string[];
}

export interface AuthorizedSourceState {
  experiment: { _id: string; publicDemo?: boolean; status: string; runMode: string; taskSlug: string };
  baselineRun?: PriorRunState | null;
  challengerRun?: PriorRunState | null;
  memoryOps: readonly {
    runId: string; namespace: string; operation: string; provider: string; resultCount: number;
  }[];
}

/**
 * Pass only a source returned by an access-checked private Convex query.
 * Reject public rows (a publicly readable experiment ID is not ownership).
 * A source namespace is derived from the verified run, never chosen by input.
 */
export function selectPriorMemoryLanes(
  source: AuthorizedSourceState | null,
  expectedTask: string,
  modules: { baseline: readonly string[]; challenger: readonly string[] },
): PriorMemoryLanes {
  if (!source || source.experiment.publicDemo !== false ||
      source.experiment.status !== "completed" || source.experiment.runMode !== "live" ||
      source.experiment.taskSlug !== expectedTask) {
    throw new Error("Previous memory source is not an authorized completed private related live run.");
  }
  const lanes: PriorMemoryLanes = {};
  for (const role of ["baseline", "challenger"] as const) {
    if (!modules[role].includes("supermemory")) continue;
    const run = role === "baseline" ? source.baselineRun : source.challengerRun;
    const namespace = `exp:${source.experiment._id}:${role}`;
    if (!run || run.status !== "completed" || !run.enabledModules.includes("supermemory") ||
        !source.memoryOps.some((operation) => operation.runId === run._id &&
          operation.namespace === namespace && operation.operation === "write" &&
          operation.provider === "supermemory" && operation.resultCount > 0)) {
      throw new Error(`The prior ${role} lane has no recorded Supermemory saves. Run the first task with memory enabled for that lane.`);
    }
    lanes[role] = { namespace, runId: run._id, experimentId: source.experiment._id };
  }
  if (!lanes.baseline && !lanes.challenger) throw new Error("Enable Supermemory to import prior-run memory.");
  return lanes;
}
