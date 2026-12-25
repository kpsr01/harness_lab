import type { ModuleId } from "@/lib/types/harness";

/** Plain-language names for the interface. Internal ids stay in the registry. */
export const TOOLS: Record<ModuleId, { name: string; inline: string; by?: string; does: string }> = {
  firecrawl_docs: { name: "Live docs", inline: "live docs", by: "Firecrawl", does: "Reads documentation on the web" },
  anchor_browser: { name: "A web browser", inline: "a web browser", by: "Anchor Browser", does: "Opens its own page and tests it" },
  supermemory: { name: "Project memory", inline: "project memory", by: "Supermemory", does: "Looks up past team decisions" },
  verification_loop: { name: "Self-check", inline: "a self-check step", does: "Runs the tests before it finishes" },
  plan_mode: { name: "Plan first", inline: "a planning step", does: "Has to write a plan before editing" },
  code_search: { name: "Code search", inline: "code search", does: "Finds files and symbols quickly" },
  diff_inspector: { name: "Review own changes", inline: "a review step", does: "Re-reads its diff at the end" },
  goal_mode: { name: "Keep going", inline: "a nudge to keep going", does: "Gets nudged if it stops early" },
  multi_edit: { name: "Batch edits", inline: "batch edits", does: "Changes many places in one step" },
  read_before_edit: { name: "Read before edit", inline: "a read-first rule", does: "Can't edit a file it hasn't read" },
  parallel_tools: { name: "Parallel steps", inline: "parallel steps", does: "Runs several tools at once" },
  context_compaction: { name: "Trim history", inline: "a trimmed history", does: "Drops old output to save tokens" },
};
/** Offered first when building a test. The rest sit under "More settings". */
export const MAIN_TOOLS: ModuleId[] = ["firecrawl_docs", "anchor_browser", "supermemory", "verification_loop", "plan_mode", "code_search"];

export const TASKS: Record<string, { name: string; checks: number }> = {
  "firecrawl-buildbreak-spec": { name: "Write a validator for the Build Break rules", checks: 6 },
  "react-kanban-bugfix": { name: "Fix a broken Kanban board", checks: 6 },
  "checkout-release-audit": { name: "Test a checkout on phone, tablet and desktop", checks: 9 },
  "react-kanban-memory-followup": { name: "Add undo to the board, the way the team agreed", checks: 6 },
  "frontend-forge-build": { name: "Build an event landing page", checks: 10 },
  "clinic-accessibility-repair": { name: "Make a booking form accessible", checks: 11 },
  "responsive-incident-dashboard": { name: "Repair an incident dashboard", checks: 10 },
  "billing-idempotency-regression": { name: "Stop double credits on billing retries", checks: 8 },
  "config-resolution-navigation": { name: "Fix broken config inheritance", checks: 10 },
  "queue-recovery-holdout": { name: "Recover a crashed job queue", checks: 8 },
};
/** The jobs offered in the builder, most telling first. */
export const MAIN_TASKS = [
  "firecrawl-buildbreak-spec", "react-kanban-bugfix", "frontend-forge-build",
  "clinic-accessibility-repair", "checkout-release-audit", "react-kanban-memory-followup",
];

export const taskName = (slug: string, fallback?: string) => TASKS[slug]?.name ?? fallback ?? slug;
export const toolName = (id?: string) => TOOLS[id as ModuleId]?.name ?? id ?? "";
/** The name as it reads inside a sentence. */
export const toolInline = (id: string) => TOOLS[id as ModuleId]?.inline ?? id;
