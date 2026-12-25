import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SERVICES, eventOutcome, forExperiment } from "../convex/evidence";

const event = (kind: string, title: string, toolName?: string) => ({ kind, title, toolName });
function context(experiment: object | null, lanes: ReturnType<typeof event>[][]) {
  const rows = (table: string, wanted: Record<string, unknown>) => table === "runs" ? lanes.map((_, index) => ({ _id: index })) : lanes[wanted.runId as number];
  return { db: {
    get: async () => experiment,
    query: (table: string) => ({ withIndex: (_: string, build: (q: unknown) => unknown) => {
      const wanted: Record<string, unknown> = {};
      const q = { eq: (field: string, value: unknown) => { wanted[field] = value; return q; } };
      build(q);
      return { take: async (count: number) => rows(table, wanted).slice(0, count) };
    } }),
  } };
}
const read = (ctx: unknown, args: object = {}) => (forExperiment as unknown as { _handler: (ctx: unknown, args: object) => Promise<{ events: number; complete: boolean; services: { id: string; answered: number; failed: number }[] } | null> })
  ._handler(ctx, { experimentId: "run", ...args });
const published = { _id: "run", runMode: "live", taskSlug: "seeded", publicDemo: true, status: "completed" };

describe("what ran behind a test", () => {
  it("does not count a tool start, configuration, or model claim as proof",()=>{
    expect(eventOutcome({kind:"tool_start",title:"call browser_code",toolName:"browser_code"})).toBeUndefined();
    expect(eventOutcome({kind:"browser",title:"Anchor Browser error",toolName:"browser_code"})).toEqual({partner:"anchorbrowser",ok:false});
    expect(eventOutcome({kind:"browser",title:"Anchor Browser: preview",toolName:"browser_code"})).toEqual({partner:"anchorbrowser",ok:true});
  });
  it("names an SDK or API that the linked adapter really uses", () => {
    for (const { via, source } of SERVICES) {
      const code = readFileSync(source, "utf8").split("\n").filter(line => !/^\s*(?:\*|\/\/)/.test(line)).join("\n");
      expect(code, source).toMatch(new RegExp(via.endsWith(".io") || via.endsWith(".sh") ? `https://${via}` : `(?:from |import\\()"${via}(?:/[a-z]+)?"`));
    }
  });
  it("counts answers and failures over both agents", async () => {
    const result = await read(context(published, [
      [event("lifecycle", "daytona sandbox provisioned"), event("lifecycle", "Mastra paired workflow completed")],
      [event("lifecycle", "daytona sandbox provisioned"), event("docs", "Firecrawl scraped https://buildbreak.sh/", "docs_fetch"), event("docs", "Firecrawl search error", "docs_search"), event("thought", "Supermemory saved note", "memory_save")],
    ]));
    expect(result).toMatchObject({ events: 6, complete: true });
    expect(result!.services.map(({ id, answered, failed }) => [id, answered, failed])).toEqual([["daytona", 2, 0], ["mastra", 1, 0], ["firecrawl", 1, 1]]);
  });
  it("says when a run was too long to count in full", async () => {
    expect(await read(context(published, [Array.from({ length: 501 }, () => event("thought", "x"))]))).toMatchObject({ events: 500, complete: false });
  });
  it("keeps a private run private", async () => {
    const secret = { ...published, publicDemo: false, readToken: "right-token" };
    expect(await read(context(secret, [[]]))).toBeNull();
    expect(await read(context(secret, [[]]), { readToken: "wrong-token" })).toBeNull();
    expect(await read(context(secret, [[]]), { readToken: "right-token" })).toMatchObject({ events: 0 });
  });
});
