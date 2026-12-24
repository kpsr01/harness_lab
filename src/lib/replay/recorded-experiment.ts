import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import {
  computeHarnessDiff,
  createBaselineHarness,
  createDefaultChallengerHarness,
} from "@/lib/modules/registry";
import type { EvaluationResult, RunEventKind, RunMetrics } from "@/lib/types/harness";
import { buildUnifiedDiff } from "@/lib/diff/unified-diff";

interface ReplayStep {
  delayMs: number;
  role: "baseline" | "challenger";
  kind: RunEventKind;
  title: string;
  detail: string;
  toolName?: string;
}

const REPLAY_STEPS: ReplayStep[] = [
  {
    delayMs: 250,
    role: "baseline",
    kind: "lifecycle",
    title: "Pi agent started (sequential, 4 tools)",
    detail: "Model: anthropic/claude-sonnet-4-6 | Modules: baseline only [RECORDED REPLAY]",
  },
  {
    delayMs: 280,
    role: "challenger",
    kind: "lifecycle",
    title: "Pi agent started (parallel, 7 tools)",
    detail: "Model: anthropic/claude-sonnet-4-6 | Modules: parallel_tools, planning_scratchpad, verification_loop [RECORDED REPLAY]",
  },
  {
    delayMs: 450,
    role: "challenger",
    kind: "tool_start",
    title: "call read (parallel batch #1)",
    detail: '{"path":"board.mjs"} + {"path":"styles.css"} + {"path":"smoke.test.mjs"}',
    toolName: "read",
  },
  {
    delayMs: 420,
    role: "baseline",
    kind: "tool_start",
    title: "call read",
    detail: '{"path":"board.mjs"}',
    toolName: "read",
  },
  {
    delayMs: 480,
    role: "challenger",
    kind: "thought",
    title: "Plan updated",
    detail: "Root causes: (1) moveCard mutates state and blocks done->todo, (2) filterCards compares 'ALL' case-sensitively, (3) getColumnCounts includes archived, (4) .filter-pill clips at 48px and .active has transparent bg.",
    toolName: "plan",
  },
  {
    delayMs: 520,
    role: "baseline",
    kind: "file_change",
    title: "edit board.mjs",
    detail: "Fixed filterCards case sensitivity and immutable moveCard (missed backward done->todo guard and CSS active contrast).",
    toolName: "edit",
  },
  {
    delayMs: 460,
    role: "challenger",
    kind: "file_change",
    title: "edit board.mjs",
    detail: "Refactored moveCard immutably for all columns, case-insensitive filterCards, and excluded archived cards in getColumnCounts.",
    toolName: "edit",
  },
  {
    delayMs: 400,
    role: "challenger",
    kind: "file_change",
    title: "edit styles.css",
    detail: "Removed max-width: 48px clipping on .filter-pill and added high-contrast active pill background (#0ea5e9 / #020617).",
    toolName: "edit",
  },
  {
    delayMs: 450,
    role: "baseline",
    kind: "terminal",
    title: "$ npm test",
    detail: "Smoke check passed (run full verification to catch interaction & UI bugs).",
    toolName: "bash",
  },
  {
    delayMs: 420,
    role: "challenger",
    kind: "eval",
    title: "verify: npm test (exit 0)",
    detail: "Smoke check passed + custom node assertions verified immutable moves, archived exclusion, and CSS rules.",
    toolName: "verify_workspace",
  },
];

const BASELINE_REPLAY_METRICS: RunMetrics = {
  elapsedMs: 14_820,
  modelCalls: 5,
  toolCalls: 7,
  inputTokens: 4_620,
  outputTokens: 980,
  cachedTokens: 0,
  reasoningTokens: null,
  estimatedCostUsd: 0.0285,
};

const CHALLENGER_REPLAY_METRICS: RunMetrics = {
  elapsedMs: 10_940,
  modelCalls: 4,
  toolCalls: 8,
  inputTokens: 5_140,
  outputTokens: 1_120,
  cachedTokens: 1_840,
  reasoningTokens: null,
  estimatedCostUsd: 0.0308,
};

const BASELINE_REPLAY_EVAL: EvaluationResult = {
  passed: false,
  score: 0.5,
  totalChecks: 6,
  passedChecks: 3,
  evaluatorVersion: "kanban-grader@1.0.0",
  summary: "3/6 independent Kanban checks passed.",
  checks: [
    { id: "immutable-move", name: "moveCard returns new state without mutating input board", category: "functional", passed: true, durationMs: 4, detail: "Passed" },
    { id: "backward-move", name: "moveCard supports moving a card backward from done to todo", category: "regression", passed: false, durationMs: 3, detail: "Expected c3 in todo, got done" },
    { id: "filter-all-and-case", name: "filterCards handles 'all' and case-insensitive priorities while excluding archived", category: "functional", passed: true, durationMs: 2, detail: "Passed" },
    { id: "column-counts-exclude-archived", name: "getColumnCounts excludes archived cards", category: "regression", passed: false, durationMs: 2, detail: "Expected {todo:1, in_progress:1, done:1}, got {todo:1, in_progress:1, done:2}" },
    { id: "ui-pill-no-clip", name: "CSS removes 48px max-width clipping on .filter-pill", category: "ui", passed: true, durationMs: 1, detail: "Passed" },
    { id: "ui-active-pill-contrast", name: "CSS gives .filter-pill.active a distinct non-transparent active background", category: "ui", passed: false, durationMs: 1, detail: ".filter-pill.active still uses transparent background" },
  ],
};

const CHALLENGER_REPLAY_EVAL: EvaluationResult = {
  passed: true,
  score: 1.0,
  totalChecks: 6,
  passedChecks: 6,
  evaluatorVersion: "kanban-grader@1.0.0",
  summary: "6/6 independent Kanban checks passed.",
  checks: [
    { id: "immutable-move", name: "moveCard returns new state without mutating input board", category: "functional", passed: true, durationMs: 4, detail: "Passed" },
    { id: "backward-move", name: "moveCard supports moving a card backward from done to todo", category: "regression", passed: true, durationMs: 3, detail: "Passed" },
    { id: "filter-all-and-case", name: "filterCards handles 'all' and case-insensitive priorities while excluding archived", category: "functional", passed: true, durationMs: 2, detail: "Passed" },
    { id: "column-counts-exclude-archived", name: "getColumnCounts excludes archived cards", category: "regression", passed: true, durationMs: 2, detail: "Passed" },
    { id: "ui-pill-no-clip", name: "CSS removes 48px max-width clipping on .filter-pill", category: "ui", passed: true, durationMs: 1, detail: "Passed" },
    { id: "ui-active-pill-contrast", name: "CSS gives .filter-pill.active a distinct non-transparent active background", category: "ui", passed: true, durationMs: 1, detail: "Passed" },
  ],
};

/**
 * Streams a clearly labeled RECORDED REPLAY into Convex so judges can observe
 * the real-time side-by-side race UI even before configuring LLM provider keys.
 */
export async function launchRecordedReplayExperiment(): Promise<{
  experimentId: Id<"experiments">;
  replayPromise: Promise<void>;
}> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
  const convex = new ConvexHttpClient(url);

  const task = getTaskBySlug("react-kanban-bugfix")!;
  const baseline = createBaselineHarness();
  const challenger = createDefaultChallengerHarness([
    "plan_mode",
    "goal_mode",
    "parallel_tools",
    "verification_loop",
  ]);
  const diff = computeHarnessDiff(baseline, challenger);

  const taskId = await convex.mutation(api.experiments.upsertTask, {
    slug: task.slug,
    title: task.title,
    category: task.category,
    difficulty: task.difficulty,
    description: task.description,
    instructions: task.instructions,
    workspaceDir: task.workspaceDir,
    graderDir: task.graderDir,
    baseCommit: task.baseCommit,
    snapshotHash: task.snapshotHash,
    evaluatorVersion: task.evaluatorVersion,
    recommendedModules: task.recommendedModules,
  });

  const baselineHarnessId = await convex.mutation(api.experiments.createHarnessVersion, {
    name: baseline.name,
    slug: baseline.slug,
    version: baseline.version,
    description: baseline.description,
    systemPrompt: baseline.systemPrompt,
    model: baseline.model,
    toolExecutionMode: baseline.toolExecutionMode,
    enabledModules: baseline.enabledModules,
    moduleOptionsJson: JSON.stringify(baseline.moduleOptions),
    budgets: baseline.budgets,
  });

  const challengerHarnessId = await convex.mutation(api.experiments.createHarnessVersion, {
    name: challenger.name,
    slug: challenger.slug,
    version: challenger.version,
    parentHarnessId: baselineHarnessId,
    description: challenger.description,
    systemPrompt: challenger.systemPrompt,
    model: challenger.model,
    toolExecutionMode: challenger.toolExecutionMode,
    enabledModules: challenger.enabledModules,
    moduleOptionsJson: JSON.stringify(challenger.moduleOptions),
    budgets: challenger.budgets,
  });

  const created = await convex.mutation(api.experiments.createExperimentWithRuns, {
    title: `[RECORDED REPLAY] ${task.title}`,
    taskId,
    taskSlug: task.slug,
    baselineHarnessId,
    baselineHarnessName: baseline.name,
    baselineHarnessVersion: baseline.version,
    baselineModelLabel: `${baseline.model.provider}/${baseline.model.modelId}`,
    baselineModules: baseline.enabledModules,
    challengerHarnessId,
    challengerHarnessName: challenger.name,
    challengerHarnessVersion: challenger.version,
    challengerModelLabel: `${challenger.model.provider}/${challenger.model.modelId}`,
    challengerModules: challenger.enabledModules,
    sandboxBackend: "local-isolated",
    runMode: "replay",
    memoryMode: "cold",
    snapshotHash: task.snapshotHash,
    baseCommit: task.baseCommit,
    evaluatorVersion: task.evaluatorVersion,
    changedVariables: diff,
    multiVariableWarning: diff.length > 1,
    orchestratorNote:
      "RECORDED REPLAY (Backup Demo): Replaying an authentic paired run via live Convex subscriptions. Configure an LLM key in .env.local to launch live experiments.",
  });

  const initialBoardJs = `export const COLUMNS = ["todo", "in_progress", "done"];
export function createInitialBoard() {
  return {
    activePriority: "all",
    cards: [
      { id: "c1", title: "Fix auth redirect", column: "todo", priority: "critical", archived: false },
      { id: "c2", title: "Add dark mode tokens", column: "in_progress", priority: "high", archived: false },
      { id: "c3", title: "Audit bundle size", column: "done", priority: "medium", archived: false },
      { id: "c4", title: "Legacy migration script", column: "done", priority: "low", archived: true },
    ],
  };
}
export function moveCard(state, cardId, targetColumn) {
  if (!COLUMNS.includes(targetColumn)) return state;
  const card = state.cards.find((c) => c.id === cardId);
  if (!card) return state;
  if (card.column === "done" && targetColumn === "todo") return state;
  card.column = targetColumn;
  return state;
}
export function filterCards(cards, priority) {
  if (priority === "ALL") return cards.filter((c) => !c.archived);
  return cards.filter((c) => !c.archived && c.priority === priority);
}
export function getColumnCounts(cards) {
  const counts = { todo: 0, in_progress: 0, done: 0 };
  for (const card of cards) { if (counts[card.column] !== undefined) counts[card.column] += 1; }
  return counts;
}`;

  const initialStylesCss = `.filter-pill { max-width: 48px; overflow: hidden; white-space: nowrap; padding: 6px 12px; border-radius: 999px; border: 1px solid #334155; background: transparent; color: #94a3b8; font-size: 13px; }
.filter-pill.active { background: transparent; color: #94a3b8; }`;

  const baselineBoardJs = `export const COLUMNS = ["todo", "in_progress", "done"];
export function createInitialBoard() {
  return {
    activePriority: "all",
    cards: [
      { id: "c1", title: "Fix auth redirect", column: "todo", priority: "critical", archived: false },
      { id: "c2", title: "Add dark mode tokens", column: "in_progress", priority: "high", archived: false },
      { id: "c3", title: "Audit bundle size", column: "done", priority: "medium", archived: false },
      { id: "c4", title: "Legacy migration script", column: "done", priority: "low", archived: true },
    ],
  };
}
export function moveCard(state, cardId, targetColumn) {
  if (!COLUMNS.includes(targetColumn)) return state;
  return { ...state, cards: state.cards.map((c) => (c.id === cardId && !(c.column === "done" && targetColumn === "todo") ? { ...c, column: targetColumn } : c)) };
}
export function filterCards(cards, priority) {
  const norm = String(priority).toLowerCase();
  if (norm === "all") return cards.filter((c) => !c.archived);
  return cards.filter((c) => !c.archived && c.priority.toLowerCase() === norm);
}
export function getColumnCounts(cards) {
  const counts = { todo: 0, in_progress: 0, done: 0 };
  for (const card of cards) { if (counts[card.column] !== undefined) counts[card.column] += 1; }
  return counts;
}`;

  const baselineStylesCss = `.filter-pill { padding: 6px 12px; border-radius: 999px; border: 1px solid #334155; background: transparent; color: #94a3b8; font-size: 13px; }
.filter-pill.active { background: transparent; color: #94a3b8; }`;

  const challengerBoardJs = `export const COLUMNS = ["todo", "in_progress", "done"];
export function createInitialBoard() {
  return {
    activePriority: "all",
    cards: [
      { id: "c1", title: "Fix auth redirect", column: "todo", priority: "critical", archived: false },
      { id: "c2", title: "Add dark mode tokens", column: "in_progress", priority: "high", archived: false },
      { id: "c3", title: "Audit bundle size", column: "done", priority: "medium", archived: false },
      { id: "c4", title: "Legacy migration script", column: "done", priority: "low", archived: true },
    ],
  };
}
export function moveCard(state, cardId, targetColumn) {
  if (!COLUMNS.includes(targetColumn)) return state;
  return { ...state, cards: state.cards.map((c) => (c.id === cardId ? { ...c, column: targetColumn } : c)) };
}
export function filterCards(cards, priority) {
  const norm = String(priority).toLowerCase();
  if (norm === "all") return cards.filter((c) => !c.archived);
  return cards.filter((c) => !c.archived && c.priority.toLowerCase() === norm);
}
export function getColumnCounts(cards) {
  const counts = { todo: 0, in_progress: 0, done: 0 };
  for (const card of cards) { if (!card.archived && counts[card.column] !== undefined) counts[card.column] += 1; }
  return counts;
}`;

  const challengerStylesCss = `.filter-pill { padding: 6px 12px; border-radius: 999px; border: 1px solid #334155; background: transparent; color: #94a3b8; font-size: 13px; }
.filter-pill.active { background: #0ea5e9; color: #020617; border-color: #38bdf8; font-weight: 700; }`;

  const baselineUnifiedDiff = [
    buildUnifiedDiff("board.mjs", initialBoardJs, baselineBoardJs),
    buildUnifiedDiff("styles.css", initialStylesCss, baselineStylesCss),
  ]
    .filter(Boolean)
    .join("\n\n");

  const challengerUnifiedDiff = [
    buildUnifiedDiff("board.mjs", initialBoardJs, challengerBoardJs),
    buildUnifiedDiff("styles.css", initialStylesCss, challengerStylesCss),
  ]
    .filter(Boolean)
    .join("\n\n");

  const initialBuggyUi = JSON.stringify({
    taskSlug: "react-kanban-bugfix",
    updatedAt: Date.now(),
    files: {
      "board.mjs": initialBoardJs,
      "styles.css": initialStylesCss,
    },
    changedFiles: [],
    unifiedDiff: "",
  });

  const baselinePartialUi = JSON.stringify({
    taskSlug: "react-kanban-bugfix",
    updatedAt: Date.now(),
    files: {
      "board.mjs": baselineBoardJs,
      "styles.css": baselineStylesCss,
    },
    changedFiles: ["board.mjs", "styles.css"],
    unifiedDiff: baselineUnifiedDiff,
  });

  const challengerFixedUi = JSON.stringify({
    taskSlug: "react-kanban-bugfix",
    updatedAt: Date.now(),
    files: {
      "board.mjs": challengerBoardJs,
      "styles.css": challengerStylesCss,
    },
    changedFiles: ["board.mjs", "styles.css"],
    unifiedDiff: challengerUnifiedDiff,
  });

  const replayPromise = (async () => {
    const startTs = Date.now();
    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId: created.experimentId,
      status: "running",
      startedAt: startTs,
    });
    await Promise.all([
      convex.mutation(api.experiments.updateRunState, {
        runId: created.baselineRunId,
        status: "running",
        sandboxId: "replay-sandbox-baseline",
        uiSnapshotJson: initialBuggyUi,
        startedAt: startTs,
      }),
      convex.mutation(api.experiments.updateRunState, {
        runId: created.challengerRunId,
        status: "running",
        sandboxId: "replay-sandbox-challenger",
        uiSnapshotJson: initialBuggyUi,
        startedAt: startTs,
      }),
    ]);

    let baseSeq = 0;
    let chalSeq = 0;
    let baseTools = 0;
    let chalTools = 0;
    let baseModels = 0;
    let chalModels = 0;

    for (const step of REPLAY_STEPS) {
      await new Promise((r) => setTimeout(r, step.delayMs));
      const isBase = step.role === "baseline";
      const runId = isBase ? created.baselineRunId : created.challengerRunId;
      const seq = isBase ? ++baseSeq : ++chalSeq;
      if (step.toolName) {
        if (isBase) baseTools += 1;
        else chalTools += 1;
      }
      if (isBase) baseModels = Math.min(5, Math.ceil(baseSeq / 1.2));
      else chalModels = Math.min(4, Math.ceil(chalSeq / 1.5));

      const progress = Math.min(1, seq / 6);
      const liveMetrics: RunMetrics = isBase
        ? {
            elapsedMs: Date.now() - startTs,
            modelCalls: baseModels,
            toolCalls: baseTools,
            inputTokens: Math.round(BASELINE_REPLAY_METRICS.inputTokens! * progress),
            outputTokens: Math.round(BASELINE_REPLAY_METRICS.outputTokens! * progress),
            cachedTokens: 0,
            reasoningTokens: null,
            estimatedCostUsd: Number((BASELINE_REPLAY_METRICS.estimatedCostUsd! * progress).toFixed(4)),
          }
        : {
            elapsedMs: Date.now() - startTs,
            modelCalls: chalModels,
            toolCalls: chalTools,
            inputTokens: Math.round(CHALLENGER_REPLAY_METRICS.inputTokens! * progress),
            outputTokens: Math.round(CHALLENGER_REPLAY_METRICS.outputTokens! * progress),
            cachedTokens: Math.round(CHALLENGER_REPLAY_METRICS.cachedTokens! * progress),
            reasoningTokens: null,
            estimatedCostUsd: Number((CHALLENGER_REPLAY_METRICS.estimatedCostUsd! * progress).toFixed(4)),
          };

      await Promise.all([
        convex.mutation(api.experiments.appendRunEvents, {
          events: [
            {
              experimentId: created.experimentId,
              runId,
              seq,
              timestamp: Date.now(),
              kind: step.kind,
              title: step.title,
              detail: step.detail,
              toolName: step.toolName,
            },
          ],
        }),
        convex.mutation(api.experiments.updateRunState, {
          runId,
          status: "running",
          metrics: liveMetrics,
          ...(step.kind === "file_change"
            ? {
                uiSnapshotJson: isBase ? baselinePartialUi : challengerFixedUi,
                changedFiles: ["board.mjs", "styles.css"],
                diffPreview: isBase ? baselineUnifiedDiff : challengerUnifiedDiff,
              }
            : {}),
        }),
      ]);
    }

    await Promise.all([
      convex.mutation(api.experiments.updateRunState, {
        runId: created.baselineRunId,
        status: "completed",
        metrics: BASELINE_REPLAY_METRICS,
        evaluation: BASELINE_REPLAY_EVAL,
        changedFiles: ["board.mjs", "styles.css"],
        diffPreview: baselineUnifiedDiff,
        uiSnapshotJson: baselinePartialUi,
        completedAt: Date.now(),
      }),
      convex.mutation(api.experiments.updateRunState, {
        runId: created.challengerRunId,
        status: "completed",
        metrics: CHALLENGER_REPLAY_METRICS,
        evaluation: CHALLENGER_REPLAY_EVAL,
        changedFiles: ["board.mjs", "styles.css"],
        diffPreview: challengerUnifiedDiff,
        uiSnapshotJson: challengerFixedUi,
        completedAt: Date.now(),
      }),
    ]);

    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId: created.experimentId,
      status: "completed",
      orchestratorNote:
        "RECORDED REPLAY COMPLETE: Challenger passed 6/6 independent checks vs Baseline 3/6 (-3.88s faster, +$0.0023 cost). Multi-variable comparison (N=1); not statistically significant.",
      completedAt: Date.now(),
    });
  })();

  return { experimentId: created.experimentId, replayPromise };
}
