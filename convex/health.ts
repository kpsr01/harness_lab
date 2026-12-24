import { query } from "./_generated/server";
import { v } from "convex/values";

export const ping = query({
  args: {},
  returns: v.object({
    status: v.literal("ok"),
  }),
  handler: async () => {
    return { status: "ok" as const };
  },
});
