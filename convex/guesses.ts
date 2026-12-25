import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

const pick = v.union(v.literal("a"), v.literal("b"), v.literal("same"));

/** Record one guess per visitor. A second guess on the same run is ignored, so
 * nobody can change their answer after they have seen the grades. */
export const cast = mutation({
  args: { experimentId: v.id("experiments"), visitor: v.string(), pick },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!/^[a-f0-9-]{36}$/.test(args.visitor)) throw new Error("Invalid visitor.");
    const experiment = await ctx.db.get("experiments", args.experimentId);
    // Only published, finished runs collect guesses. Private runs stay private.
    if (!experiment?.publicDemo || experiment.status !== "completed") return null;
    const existing = await ctx.db.query("guesses")
      .withIndex("by_experiment_visitor", q => q.eq("experimentId", args.experimentId).eq("visitor", args.visitor)).first();
    if (existing) return null;
    await ctx.db.insert("guesses", args);
    const total = await ctx.db.query("guessTotals")
      .withIndex("by_experiment", q => q.eq("experimentId", args.experimentId)).first();
    if (total) await ctx.db.patch("guessTotals", total._id, { [args.pick]: total[args.pick] + 1 });
    else await ctx.db.insert("guessTotals", { experimentId: args.experimentId, a: 0, b: 0, same: 0, [args.pick]: 1 });
    return null;
  },
});

/** Live totals. Every open page updates when someone else guesses. */
export const totals = query({
  args: { experimentId: v.id("experiments") },
  returns: v.object({ a: v.number(), b: v.number(), same: v.number() }),
  handler: async (ctx, { experimentId }) => {
    const total = await ctx.db.query("guessTotals").withIndex("by_experiment", q => q.eq("experimentId", experimentId)).first();
    return { a: total?.a ?? 0, b: total?.b ?? 0, same: total?.same ?? 0 };
  },
});
