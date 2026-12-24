import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireWorkerToken, workerTokenArg } from "./worker-auth";

const TERMINAL = new Set(["completed", "failed", "cancelled"]);

// Worker-only; the Next route separately verifies the original experiment's
// read capability and requires an authenticated operator before claiming.
export const get = query({
  args: { workerToken: workerTokenArg, experimentId: v.id("experiments") },
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    return await ctx.db.query("experimentDebriefs").withIndex("by_experiment", q => q.eq("experimentId", args.experimentId)).unique();
  },
});

export const claim = mutation({
  args: { workerToken: workerTokenArg, experimentId: v.id("experiments") },
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const experiment = await ctx.db.get("experiments", args.experimentId);
    if (!experiment || !TERMINAL.has(experiment.status)) throw new Error("Debrief is only available for a finished experiment.");
    const existing = await ctx.db.query("experimentDebriefs").withIndex("by_experiment", q => q.eq("experimentId", args.experimentId)).unique();
    if (existing) return { claimed: false };
    await ctx.db.insert("experimentDebriefs", {experimentId: args.experimentId, status: "pending", requestedAt: Date.now()});
    return { claimed: true };
  },
});

export const finish = mutation({
  args: { workerToken: workerTokenArg, experimentId: v.id("experiments"), resultJson: v.optional(v.string()) },
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const row = await ctx.db.query("experimentDebriefs").withIndex("by_experiment", q => q.eq("experimentId", args.experimentId)).unique();
    if (!row || row.status !== "pending") return false;
    if (args.resultJson && args.resultJson.length > 4000) throw new Error("Debrief result too large.");
    await ctx.db.patch("experimentDebriefs", row._id, {
      status: args.resultJson ? "ready" : "unavailable",
      ...(args.resultJson ? {resultJson: args.resultJson} : {}),
      completedAt: Date.now(),
    });
    return true;
  },
});
