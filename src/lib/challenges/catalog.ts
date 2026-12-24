import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TaskManifest } from "@/lib/types/harness";

function computeDirectoryHash(dirPath: string): string {
  const hash = crypto.createHash("sha256");
  try {
    const entries = fs.readdirSync(dirPath).sort();
    for (const entry of entries) {
      const full = path.join(dirPath, entry);
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        hash.update(entry);
        hash.update(fs.readFileSync(full));
      }
    }
    return hash.digest("hex").slice(0, 12);
  } catch {
    return "unhashed";
  }
}

export function getSeededTasks(): TaskManifest[] {
  const root = process.cwd();
  const kanbanDir = path.join(root, "challenges", "react-kanban-bugfix");
  const firecrawlDir = path.join(root, "challenges", "firecrawl-buildbreak-spec");
  const memoryDir = path.join(root, "challenges", "react-kanban-memory-followup");

  return [
    {
      slug: "react-kanban-bugfix",
      title: "Live UI & State Bugfix (Anchor Browser + Plan / /goal)",
      category: "react-ui-bugfix",
      difficulty: "intermediate",
      description:
        "Fix visible priority pill clipping, invisible active filter state, immutable backward column moves, case-insensitive filtering, and archived counts. Showcases Anchor Browser live preview inspection, Plan Mode, and /goal Mode.",
      instructions: `Fix all functional and visual UI bugs in this Kanban board workspace:
1. In \`board.mjs\`:
   - \`moveCard(state, cardId, targetColumn)\` must be immutable (never mutate \`state\`, \`state.cards\`, or card objects) and allow moving cards between any valid columns, including backward from \`done\` to \`todo\`.
   - \`filterCards(cards, priority)\` must match priority case-insensitively (e.g. \`"all"\`, \`"ALL"\`, \`"CRITICAL"\`) and always exclude archived cards.
   - \`getColumnCounts(cards)\` must exclude archived cards from column totals.
2. In \`styles.css\`:
   - Inspect the rendered board UI (use \`browser_inspect\` if available) and fix the label clipping on \`.filter-pill\` as well as the visually indistinguishable \`.filter-pill.active\` state so active pills have clear non-transparent contrast.
3. Verify every functional and visual requirement thoroughly — note that \`npm test\` only runs a minimal smoke check.`,
      workspaceDir: kanbanDir,
      graderDir: path.join(root, "graders", "react-kanban-bugfix"),
      baseCommit: "seeded-v2",
      snapshotHash: computeDirectoryHash(kanbanDir),
      evaluatorVersion: "kanban-grader@1.0.0",
      recommendedModules: ["plan_mode", "goal_mode", "parallel_tools", "anchor_browser"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "firecrawl-buildbreak-spec",
      title: "Live External Spec Implementation (Firecrawl Docs)",
      category: "docs-implementation",
      difficulty: "advanced",
      description:
        "Implement a Build Break submission & partner validator directly from the live JS-rendered specification at https://buildbreak.sh/. Showcases Firecrawl live Markdown scraping vs. plain shell baseline.",
      instructions: `Implement all four exported functions in \`spec-validator.mjs\` strictly matching the LIVE specification published at https://buildbreak.sh/ (use \`docs_fetch\` on https://buildbreak.sh/ if available):
1. \`getEventRules()\` -> \`{ startDate, endDate, maxTeamSize, totalWeeks }\` matching the live Build Break dates, max team size, and number of weeks.
2. \`getParticipantCreditPartners()\` -> lowercase partner ids for the exact partners listed under Participant Credits on https://buildbreak.sh/ as giving credits to every builder on signup.
3. \`getPartnerDocsUrl(partnerId)\` -> official Docs URL from https://buildbreak.sh/ for each Build Break partner id (including \`convex\`, \`daytona\`, \`firecrawl\`, \`supermemory\`, \`anchorbrowser\`, \`mastra\`), or \`null\` if unknown.
4. \`validateSubmission({ repoUrl, liveUrl, startedAt, teamSize, partnerIds })\` -> \`{ eligible: boolean, reasons: string[] }\` enforcing GitHub https repo URL, https live URL, start date on/after Build Break start date, team size 1..maxTeamSize, and Convex + at least one other official partner.
Verify every function thoroughly before finishing.`,
      workspaceDir: firecrawlDir,
      graderDir: path.join(root, "graders", "firecrawl-buildbreak-spec"),
      baseCommit: "seeded-v2",
      snapshotHash: computeDirectoryHash(firecrawlDir),
      evaluatorVersion: "buildbreak-spec-grader@1.0.0",
      recommendedModules: ["firecrawl_docs", "plan_mode", "goal_mode", "verification_loop"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "react-kanban-memory-followup",
      title: "Cross-Session Architecture Memory (Supermemory)",
      category: "memory-followup",
      difficulty: "advanced",
      description:
        "Held-out Kanban undo/redo & shortcut task governed by Session 1 team ADRs stored in isolated Supermemory namespaces. Compare warm Supermemory vs. baseline without memory.",
      instructions: `Implement immutable undo/redo history and keyboard shortcut resolution in \`history.mjs\` for the Kanban codebase.
IMPORTANT: This module must follow the team's Session 1 Kanban Architecture Decision Records (ADRs) stored in project memory (search project memory via \`memory_search\` if enabled in your harness):
1. \`createHistory(initialPresent)\`, \`pushState(history, nextPresent)\`, \`undo(history)\`, \`redo(history)\` must maintain immutable \`past\`, \`present\`, \`future\` arrays, clear \`future\` on \`pushState\`, and treat empty-boundary undo/redo as safe no-ops — PLUS enforce any history depth cap and revision tracking conventions from Session 1 ADRs.
2. \`resolveBoardShortcut(event)\` must resolve keyboard shortcuts according to the team's Session 1 Kanban shortcut ADR (undo, redo, and any filter-reset bindings).
Verify all behavior thoroughly before concluding.`,
      workspaceDir: memoryDir,
      graderDir: path.join(root, "graders", "react-kanban-memory-followup"),
      baseCommit: "seeded-v2",
      snapshotHash: computeDirectoryHash(memoryDir),
      evaluatorVersion: "kanban-memory-grader@2.0.0",
      memoryFollowUpOf: "react-kanban-bugfix",
      recommendedModules: ["supermemory", "plan_mode", "goal_mode", "verification_loop"],
      defaultMemoryMode: "warm",
      warmMemoryNotes: [
        "Session 1 Kanban ADR-001 (History Depth Cap): All Kanban history stacks in history.mjs MUST cap `past.length` at MAX_HISTORY_DEPTH = 50 by dropping oldest past entries when pushing beyond 50.",
        "Session 1 Kanban ADR-002 (Monotonic Revision Counter): Every history state object MUST include a numeric `revision` field starting at `revision: 1` in `createHistory(initialPresent)`, incremented by +1 on every `pushState`, and preserved (not decremented) on `undo` and `redo`.",
        "Session 1 Kanban ADR-003 (Keyboard Shortcuts): `resolveBoardShortcut(event)` MUST map Cmd/Ctrl+Z (no Shift) -> 'undo', Cmd/Ctrl+Shift+Z or Ctrl+Y -> 'redo', and Escape (no modifiers) -> 'clear_filter'; return null otherwise.",
      ],
    },
  ];
}

export function getTaskBySlug(slug: string): TaskManifest | undefined {
  return getSeededTasks().find((t) => t.slug === slug);
}
