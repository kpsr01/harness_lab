import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { TaskManifest } from "@/lib/types/harness";

/** Stable recursive, length-delimited digest over actual starter files.
 * No unverified "unhashed" value is accepted for a seeded benchmark. */
function computeDirectoryHash(dirPath: string): string {
  const hash = crypto.createHash("sha256");
  function walk(root: string, prefix = "") {
    for (const entry of fs.readdirSync(root, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = path.join(root, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(full, relative);
      else if (entry.isFile()) {
        const bytes = fs.readFileSync(full);
        hash.update(JSON.stringify([relative, bytes.length]));
        hash.update("\n");
        hash.update(bytes);
      } else throw new Error("Benchmark starter contains a non-regular file: " + relative);
    }
  }
  walk(dirPath);
  return hash.digest("hex");
}

export function getSeededTasks(): TaskManifest[] {
  const root = process.cwd();
  const kanbanDir = path.join(root, "challenges", "react-kanban-bugfix");
  const checkoutDir = path.join(root, "challenges", "checkout-release-audit");
  const incidentDir = path.join(root, "challenges", "responsive-incident-dashboard");
  const firecrawlDir = path.join(root, "challenges", "firecrawl-buildbreak-spec");
  const memoryDir = path.join(root, "challenges", "react-kanban-memory-followup");

  const billingDir = path.join(root, "challenges", "billing-idempotency-regression");
  const configDir = path.join(root, "challenges", "config-resolution-navigation");
  const queueDir = path.join(root, "challenges", "queue-recovery-holdout");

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
   - Inspect the rendered board UI (use \`browser_inspect\` if available) and fix the label clipping on \`.filter-pill\` as well as the visually indistinguishable \`.filter-pill.active\` state so active pills have a distinct non-transparent background and WCAG AA text contrast (at least 4.5:1). Ensure filtering and Done → Todo move work in the rendered board.
3. Verify every functional and visual requirement thoroughly — note that \`npm test\` only runs a minimal smoke check.
4. Read PROJECT_ADRS.md to understand reusable team architecture decisions. If a project memory tool is enabled, save the exact relevant conventions for later coding sessions (do not implement future history/shortcut tasks now).`,
      workspaceDir: kanbanDir,
      graderDir: path.join(root, "graders", "react-kanban-bugfix"),
      baseCommit: "seeded-v3",
      snapshotHash: computeDirectoryHash(kanbanDir),
      evaluatorVersion: "kanban-grader@2.0.0",
      recommendedModules: ["plan_mode", "goal_mode", "parallel_tools", "anchor_browser"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "checkout-release-audit",
      title: "Browser-driven Checkout Release Audit",
      category: "react-ui-bugfix",
      difficulty: "advanced",
      description: "Build a reusable end-to-end browser QA audit and produce actual measured release evidence across mobile, tablet and desktop. No real payment, no external site.",
      instructions: "Read README.md. Implement audit.js to exercise the simulated checkout to confirmation, collect rendered geometry and state, reset, and save report.json from actual measurements at 360, 768 and 1280px. Do not modify the checkout fixture. Do not invent measured values.",
      workspaceDir: checkoutDir,
      graderDir: path.join(root, "graders", "checkout-release-audit"),
      baseCommit: "checkout-audit-v1",
      snapshotHash: computeDirectoryHash(checkoutDir),
      evaluatorVersion: "checkout-audit-grader@1.0.0",
      recommendedModules: ["anchor_browser"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "responsive-incident-dashboard",
      title: "Responsive Incident Desk",
      category: "react-ui-bugfix",
      difficulty: "advanced",
      description: "Fix a real rendered incident dashboard across mobile and desktop, including filter state, counts and a detail dialog. Independent Chromium checks exercise multiple UI states.",
      instructions: "Repair the incident dashboard in index.html according to README.md. Preserve its data and UI. Inspect live Chromium when available, exercise the filters and dialog, and verify the responsive layout before concluding.",
      workspaceDir: incidentDir,
      graderDir: path.join(root, "graders", "responsive-incident-dashboard"),
      baseCommit: "incident-dashboard-v1",
      snapshotHash: computeDirectoryHash(incidentDir),
      evaluatorVersion: "incident-dashboard-grader@1.0.0",
      recommendedModules: ["anchor_browser"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "billing-idempotency-regression",
      title: "Billing Webhook: Duplicate Credit Regression",
      category: "backend-regression",
      difficulty: "intermediate",
      description: "Real-issue-inspired local reproduction of Open SaaS #688: make concurrent payment-event retries idempotent with atomic credit grants and rollback.",
      instructions: "Fix the credit-delivery incident in README.md. Use the existing transactional store, keep public exports and behavior, and ensure simultaneous duplicate delivery never grants extra credits. Preserve legitimate independent grants, validation, rollback and ignored-event behavior. Run npm test and add focused regression tests. No provider network, real payments, or credentials are needed.",
      workspaceDir: billingDir,
      graderDir: path.join(root, "graders", "billing-idempotency-regression"),
      baseCommit: "frozen-benchmark-pack-v1",
      snapshotHash: computeDirectoryHash(billingDir),
      evaluatorVersion: "billing-grader@1.0.0",
      recommendedModules: ["plan_mode", "verification_loop", "diff_inspector"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "config-resolution-navigation",
      title: "Monorepo: Broken Profile Inheritance",
      category: "repo-navigation",
      difficulty: "advanced",
      description: "Original multi-package config incident: trace shared resolution across CLI, runner and devserver; repair recursive inheritance without breaking other consumers.",
      instructions: "Investigate the deployment incident in README.md. Find the shared configuration contract and package ownership docs; fix profile inheritance and deep merging at the root cause, preserving all public caller interfaces. Cover sparse nested overrides, explicit falsy values, arrays, missing and cyclic profiles, result isolation, and unsafe property names as specified. Run npm test and add regression checks. No external calls or dependencies are required.",
      workspaceDir: configDir,
      graderDir: path.join(root, "graders", "config-resolution-navigation"),
      baseCommit: "frozen-benchmark-pack-v1",
      snapshotHash: computeDirectoryHash(configDir),
      evaluatorVersion: "config-grader@1.0.0",
      recommendedModules: ["code_search", "plan_mode", "multi_edit", "verification_loop"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "queue-recovery-holdout",
      title: "Held-out: Recover a Crashed Worker Queue",
      category: "backend-regression",
      difficulty: "advanced",
      description: "Original held-out queue reliability incident: reclaim crashed leases, reject stale acknowledgements, bound retries and preserve payload isolation.",
      instructions: "Repair the recoverable export-worker queue to meet the API contract in README.md. A crashed worker must not strand a job, stale workers must not change reclaimed jobs, and retries must respect the attempt limit. Preserve existing valid behavior and object isolation. Use the injected fake clock for deterministic tests; no external queues or APIs are required. Run npm test and add focused regressions.",
      workspaceDir: queueDir,
      graderDir: path.join(root, "graders", "queue-recovery-holdout"),
      baseCommit: "frozen-benchmark-pack-v1",
      snapshotHash: computeDirectoryHash(queueDir),
      evaluatorVersion: "queue-grader@1.0.0",
      recommendedModules: ["plan_mode", "verification_loop", "read_before_edit"],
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
      baseCommit: "seeded-v3",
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
      baseCommit: "seeded-v3",
      snapshotHash: computeDirectoryHash(memoryDir),
      evaluatorVersion: "kanban-memory-grader@2.0.0",
      memoryFollowUpOf: "react-kanban-bugfix",
      recommendedModules: ["supermemory", "plan_mode", "goal_mode", "verification_loop"],
      defaultMemoryMode: "held_out",
      // Archived synthetic ADR fixture for explicitly selected warm mode only.
      // A genuine held-out trial must link a completed source model session.
      warmMemoryNotes: [
        "Archived Kanban ADR-001 (History Depth Cap): All Kanban history stacks in history.mjs MUST cap past.length at MAX_HISTORY_DEPTH = 50 by dropping oldest past entries when pushing beyond 50.",
        "Archived Kanban ADR-002 (Monotonic Revision Counter): History state objects include a numeric revision starting at 1, increment by 1 on every pushState, and preserve revision without increment/decrement on undo and redo.",
        "Archived Kanban ADR-003 (Keyboard Shortcuts): Cmd/Ctrl+Z without Shift -> undo; Cmd/Ctrl+Shift+Z or Ctrl+Y -> redo; Escape without modifiers -> clear_filter; other keys -> null.",
      ],
    },
    {
      slug: "frontend-forge-build",
      title: "Frontend Forge: Signal 24",
      category: "react-ui-bugfix",
      difficulty: "intermediate",
      description: "Build a polished, responsive event landing page with an accessible simulated registration flow from a frozen fictional brief.",
      instructions: "Read README.md. Build the Signal 24 site in self-contained index.html using the supplied facts and UI contract. Implement and verify navigation, valid and invalid registration, keyboard focus, a dark readable theme and mobile/tablet/desktop layout. No external writes, real registration or dependencies.",
      workspaceDir: path.join(root, "challenges", "frontend-forge-build"),
      graderDir: path.join(root, "graders", "frontend-forge-build"),
      baseCommit: "forge-original-v1",
      snapshotHash: computeDirectoryHash(path.join(root, "challenges", "frontend-forge-build")),
      evaluatorVersion: "frontend-forge-build@1.0.0",
      recommendedModules: ["anchor_browser", "verification_loop", "plan_mode"],
      defaultMemoryMode: "cold",
    },
    {
      slug: "clinic-accessibility-repair",
      title: "Accessibility Repair: Cedar Clinic",
      category: "react-ui-bugfix",
      difficulty: "advanced",
      description: "Fix a fictional appointment demo: responsive layout, keyboard controls, service-specific slots, required fields, and modal focus.",
      instructions: "Repair index.html using README.md. Preserve the existing content, services, fees, slots and selector contract. Fix mobile layout, keyboard accessibility, stale selection, validation, exact simulated receipts, Escape and focus restoration. No external writes or real appointments.",
      workspaceDir: path.join(root, "challenges", "clinic-accessibility-repair"),
      graderDir: path.join(root, "graders", "clinic-accessibility-repair"),
      baseCommit: "clinic-original-v1",
      snapshotHash: computeDirectoryHash(path.join(root, "challenges", "clinic-accessibility-repair")),
      evaluatorVersion: "clinic-accessibility-repair@1.0.0",
      recommendedModules: ["anchor_browser", "verification_loop", "plan_mode"],
      defaultMemoryMode: "cold",
    },
  ];
}

export function getTaskBySlug(slug: string): TaskManifest | undefined {
  return getSeededTasks().find((t) => t.slug === slug);
}
