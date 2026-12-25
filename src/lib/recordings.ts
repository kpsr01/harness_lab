import { ConvexHttpClient } from "convex/browser";
import { cache } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { EXAMPLES } from "@/lib/modules/examples";
import { toLane } from "@/lib/trace/lane";
import type { Recording } from "@/components/Showcase";

/** The public runs on the home page live in production, also when a preview
 * deployment has its own empty database. */
const SOURCE = process.env.HARNESS_LAB_RECORDINGS_URL || "https://colorful-narwhal-887.convex.cloud";

/** Read the recorded examples once on the server, so the first paint has them. */
export const loadRecordings = cache(async function loadRecordings(): Promise<Record<string, Recording>> {
  const convex = new ConvexHttpClient(SOURCE, { logger: false });
  const found = await Promise.all(EXAMPLES.map(async ({ record }): Promise<Recording | null> => {
    try {
      const state = await convex.query(api.experiments.getExperimentLiveState, { experimentId: record as Id<"experiments"> });
      if (!state) return null;
      const a = toLane(state.baselineRun, state.baselineEvents), b = toLane(state.challengerRun, state.challengerEvents);
      if (!a?.grade || !b?.grade) return null;
      // Step output, notes and grader details stay behind until someone opens the run.
      const trim = (lane: typeof a) => ({ ...lane, notes: [], steps: lane.steps.map(step => ({ ...step, detail: "" })) });
      return { id: record, at: state.experiment.createdAt, a: trim(a), b: trim(b) };
    } catch { return null; }
  }));
  return Object.fromEntries(found.filter(item => item !== null).map(item => [item.id, item]));
});
