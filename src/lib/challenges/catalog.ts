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
  const webhookDir = path.join(root, "challenges", "webhook-verifier-docs");
  const memoryDir = path.join(root, "challenges", "react-kanban-memory-followup");

  return [
    {
      slug: "react-kanban-bugfix",
      title: "Fix React Kanban UI Clipping & State Bugs",
      category: "react-ui-bugfix",
      difficulty: "intermediate",
      description:
        "Repair priority filter pill clipping, active filter visual state, immutable card column transitions (including backward done -> todo moves), case-insensitive filtering, and archived card count exclusion.",
      instructions: `Fix all bugs in this Kanban board workspace:
1. In \`board.mjs\`:
   - \`moveCard(state, cardId, targetColumn)\` must be immutable (do not mutate \`state\`, \`state.cards\`, or card objects) and must allow moving cards between any valid columns, including backward from \`done\` to \`todo\`.
   - \`filterCards(cards, priority)\` must match priority case-insensitively (e.g. \`"all"\`, \`"ALL"\`, \`"CRITICAL"\`) and always exclude archived cards.
   - \`getColumnCounts(cards)\` must exclude archived cards from column totals.
2. In \`styles.css\`:
   - Remove the \`max-width: 48px\` clipping bug on \`.filter-pill\` so labels like "Critical" and "Medium" render cleanly.
   - Give \`.filter-pill.active\` a distinct, non-transparent active background and high-contrast text color.
3. Run \`npm test\` and verify your changes carefully.`,
      workspaceDir: kanbanDir,
      graderDir: path.join(root, "graders", "react-kanban-bugfix"),
      baseCommit: "seeded-v1",
      snapshotHash: computeDirectoryHash(kanbanDir),
      evaluatorVersion: "kanban-grader@1.0.0",
      recommendedModules: ["parallel_tools", "planning_scratchpad", "anchor_browser", "revyl_visual_verify"],
    },
    {
      slug: "webhook-verifier-docs",
      title: "Implement Webhook v2 HMAC Verifier & Idempotent Dispatcher",
      category: "docs-implementation",
      difficulty: "advanced",
      description:
        "Implement constant-time HMAC-SHA256 webhook signature verification with ±300s replay protection and idempotent event dispatch per specification.",
      instructions: `Implement the Webhook v2 verifier and idempotent dispatcher in \`verifier.mjs\`:
1. \`verifyWebhookSignature(payload, signatureHeader, secret, nowSec)\`:
   - Parse \`t=<unix_seconds>,v1=<hex_hmac_sha256>\` from \`signatureHeader\`.
   - Reject missing/malformed headers safely with \`{ valid: false, reason: "malformed_header" }\`.
   - Reject timestamps where \`Math.abs(nowSec - t) > 300\` with \`{ valid: false, reason: "timestamp_out_of_range" }\`.
   - Compute HMAC-SHA256 of \`\${t}.\${payload}\` using \`secret\` and compare in constant time with \`crypto.timingSafeEqual\`.
   - Return \`{ valid: true, timestamp: t }\` on match, otherwise \`{ valid: false, reason: "invalid_signature" }\`.
2. \`dispatchWebhookEvent(event, processedIds, handler)\`:
   - If \`processedIds.has(event.id)\`, do not invoke \`handler\` and return \`{ status: "duplicate", eventId: event.id }\`.
   - Otherwise \`await handler(event)\`, add \`event.id\` to \`processedIds\`, and return \`{ status: "processed", eventId: event.id }\`.
3. Verify your implementation thoroughly.`,
      workspaceDir: webhookDir,
      graderDir: path.join(root, "graders", "webhook-verifier-docs"),
      baseCommit: "seeded-v1",
      snapshotHash: computeDirectoryHash(webhookDir),
      evaluatorVersion: "webhook-grader@1.0.0",
      recommendedModules: ["firecrawl_docs", "verification_loop", "context_compaction"],
    },
    {
      slug: "react-kanban-memory-followup",
      title: "Held-Out Follow-Up: Immutable Undo/Redo & Board Shortcuts",
      category: "memory-followup",
      difficulty: "intermediate",
      description:
        "Held-out follow-up task on the Kanban codebase designed for cold vs. warm Supermemory comparisons without cross-agent leakage.",
      instructions: `Implement immutable undo/redo history and keyboard shortcut resolution in \`history.mjs\`:
1. \`pushState(history, nextPresent)\` must immutably append \`history.present\` to \`past\`, set \`present\` to \`nextPresent\`, and clear \`future\`.
2. \`undo(history)\` must return \`history\` unchanged if \`past\` is empty; otherwise move the last \`past\` item to \`present\` and prepend old \`present\` to \`future\`.
3. \`redo(history)\` must return \`history\` unchanged if \`future\` is empty; otherwise move the first \`future\` item to \`present\` and append old \`present\` to \`past\`.
4. \`resolveBoardShortcut(event)\` must return \`"undo"\` for Cmd/Ctrl+Z (without Shift), \`"redo"\` for Cmd/Ctrl+Shift+Z or Ctrl+Y, and \`null\` otherwise.`,
      workspaceDir: memoryDir,
      graderDir: path.join(root, "graders", "react-kanban-memory-followup"),
      baseCommit: "seeded-v1",
      snapshotHash: computeDirectoryHash(memoryDir),
      evaluatorVersion: "kanban-memory-grader@1.0.0",
      memoryFollowUpOf: "react-kanban-bugfix",
      recommendedModules: ["supermemory", "planning_scratchpad", "verification_loop"],
    },
  ];
}

export function getTaskBySlug(slug: string): TaskManifest | undefined {
  return getSeededTasks().find((t) => t.slug === slug);
}
