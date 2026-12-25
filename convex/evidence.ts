import { query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { v } from "convex/values";
import { canReadExperiment } from "./experiments";

/** The services an agent run can touch, and the SDK or API each adapter calls.
 * The run page shows these next to what the service did, with a link to `source`.
 * tests/evidence.test.ts checks that every adapter really uses its `via`. */
export const SERVICES = [
  { id: "daytona", via: "@daytonaio/sdk", source: "src/lib/partners/daytona.ts" },
  { id: "mastra", via: "@mastra/core", source: "src/lib/partners/mastra.ts" },
  { id: "firecrawl", via: "@mendable/firecrawl-js", source: "src/lib/partners/firecrawl.ts" },
  { id: "anchorbrowser", via: "api.anchorbrowser.io", source: "src/lib/partners/anchorbrowser.ts" },
  { id: "supermemory", via: "supermemory", source: "src/lib/partners/supermemory.ts" },
  { id: "instabox", via: "api.instabox.sh", source: "src/lib/partners/instabox.ts" },
] as const;
export type ServiceId = (typeof SERVICES)[number]["id"];

const TOOL_SERVICE: Record<string, ServiceId> = {
  docs_fetch: "firecrawl", docs_search: "firecrawl",
  browser_inspect: "anchorbrowser", browser_code: "anchorbrowser",
  memory_search: "supermemory", memory_save: "supermemory",
};
const LIFECYCLE: Record<string, { partner: ServiceId; ok: boolean }> = {
  "Mastra paired workflow completed": { partner: "mastra", ok: true },
  "Mastra paired workflow failed": { partner: "mastra", ok: false },
  "daytona sandbox provisioned": { partner: "daytona", ok: true },
  "daytona sandbox provisioning failed": { partner: "daytona", ok: false },
  "instabox sandbox provisioned": { partner: "instabox", ok: true },
  "instabox sandbox provisioning failed": { partner: "instabox", ok: false },
};

/** Decide whether one recorded event proves that a service answered or failed.
 * Only events the worker wrote after a real call count. What the agent says,
 * which tools were switched on, and a call that merely started prove nothing. */
export function eventOutcome(event: { kind: string; title: string; toolName?: string }): { partner: ServiceId; ok: boolean } | undefined {
  if (event.kind === "lifecycle") return LIFECYCLE[event.title];
  const partner = TOOL_SERVICE[event.toolName ?? ""];
  if (event.kind === "docs" && partner === "firecrawl") {
    if (/^Firecrawl (?:error|search error)$/.test(event.title)) return { partner, ok: false };
    if (/^Firecrawl (?:scraped |search: )/.test(event.title)) return { partner, ok: true };
  }
  if (event.kind === "browser" && partner === "anchorbrowser") {
    if (event.title === "Anchor Browser error") return { partner, ok: false };
    if (/^Anchor Browser: /.test(event.title)) return { partner, ok: true };
  }
  if (event.kind === "memory" && partner === "supermemory" &&
      /^Supermemory (?:saved note$|search \(\d+ hits\)$|archive indexed and recalled \(\d+ ADRs\)$|previous-run recall verified$)/.test(event.title)) {
    return { partner, ok: true };
  }
}

const MAX_EVENTS_PER_RUN = 500;

/** Count what each service did in one finished pair, from its stored events.
 * Private runs need their read token, as everywhere else. */
export const forExperiment = query({
  args: { experimentId: v.id("experiments"), readToken: v.optional(v.string()) },
  returns: v.union(v.null(), v.object({
    events: v.number(),
    complete: v.boolean(),
    services: v.array(v.object({ id: v.string(), via: v.string(), source: v.string(), answered: v.number(), failed: v.number() })),
  })),
  handler: async (ctx, args) => {
    const experiment = await ctx.db.get("experiments", args.experimentId);
    if (!experiment || !canReadExperiment(experiment, args.readToken)) return null;
    const runs = await ctx.db.query("runs").withIndex("by_experiment", q => q.eq("experimentId", experiment._id)).take(4);
    const lanes = await Promise.all(runs.map((run: Doc<"runs">) => ctx.db.query("runEvents")
      .withIndex("by_run_seq", q => q.eq("runId", run._id)).take(MAX_EVENTS_PER_RUN + 1)));
    const events = lanes.flatMap(lane => lane.slice(0, MAX_EVENTS_PER_RUN));
    const outcomes = events.map(eventOutcome).filter(outcome => outcome !== undefined);
    return {
      events: events.length,
      complete: lanes.every(lane => lane.length <= MAX_EVENTS_PER_RUN),
      services: SERVICES.map(service => {
        const mine = outcomes.filter(outcome => outcome.partner === service.id);
        const answered = mine.filter(outcome => outcome.ok).length;
        return { ...service, answered, failed: mine.length - answered };
      }).filter(service => service.answered + service.failed > 0),
    };
  },
});
