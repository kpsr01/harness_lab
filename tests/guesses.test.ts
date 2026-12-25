import { describe, expect, it } from "vitest";
import { cast, totals } from "../convex/guesses";

type Row = Record<string, unknown> & { _id: string };
/** The few database calls the guess functions make, over plain arrays. */
function database(experiment: Partial<Row> | null) {
  const tables: Record<string, Row[]> = { guesses: [], guessTotals: [] };
  const db = {
    get: async () => experiment,
    insert: async (table: string, row: Record<string, unknown>) => { tables[table].push({ ...row, _id: `${table}${tables[table].length}` }); },
    patch: async (table: string, id: string, change: Record<string, unknown>) => { Object.assign(tables[table].find(row => row._id === id)!, change); },
    query: (table: string) => ({ withIndex: (_: string, build: (q: unknown) => unknown) => {
      const wanted: [string, unknown][] = [];
      const q = { eq: (field: string, value: unknown) => { wanted.push([field, value]); return q; } };
      build(q);
      return { first: async () => tables[table].find(row => wanted.every(([field, value]) => row[field] === value)) ?? null };
    } }),
  };
  return { tables, ctx: { db } };
}
const call = (fn: unknown, ctx: unknown, args: unknown) => (fn as { _handler: (ctx: unknown, args: unknown) => Promise<unknown> })._handler(ctx, args);
const visitor = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const experimentId = "run";

describe("guesses", () => {
  it("adds up what people guessed", async () => {
    const { ctx } = database({ publicDemo: true, status: "completed" });
    await call(cast, ctx, { experimentId, visitor: visitor(1), pick: "a" });
    await call(cast, ctx, { experimentId, visitor: visitor(2), pick: "b" });
    await call(cast, ctx, { experimentId, visitor: visitor(3), pick: "b" });
    expect(await call(totals, ctx, { experimentId })).toEqual({ a: 1, b: 2, same: 0 });
  });
  it("keeps the first guess, so nobody changes it after seeing the grades", async () => {
    const { ctx, tables } = database({ publicDemo: true, status: "completed" });
    await call(cast, ctx, { experimentId, visitor: visitor(1), pick: "a" });
    await call(cast, ctx, { experimentId, visitor: visitor(1), pick: "b" });
    expect(tables.guesses).toHaveLength(1);
    expect(await call(totals, ctx, { experimentId })).toEqual({ a: 1, b: 0, same: 0 });
  });
  it("ignores private, unfinished and unknown runs", async () => {
    for (const experiment of [{ status: "completed" }, { publicDemo: true, status: "running" }, null]) {
      const { ctx, tables } = database(experiment);
      await call(cast, ctx, { experimentId, visitor: visitor(1), pick: "a" });
      expect(tables.guesses).toHaveLength(0);
    }
  });
  it("refuses a malformed visitor id", async () => {
    const { ctx } = database({ publicDemo: true, status: "completed" });
    await expect(call(cast, ctx, { experimentId, visitor: "me", pick: "a" })).rejects.toThrow("Invalid visitor");
  });
});
