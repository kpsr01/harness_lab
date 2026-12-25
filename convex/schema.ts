import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const modelConfigValidator = v.object({
  provider: v.union(
    v.literal("anthropic"),
    v.literal("openai"),
    v.literal("google"),
    v.literal("openai-compatible"),
  ),
  modelId: v.string(),
  temperature: v.number(),
  maxTokens: v.number(),
  thinkingLevel: v.optional(
    v.union(
      v.literal("off"),
      v.literal("minimal"),
      v.literal("low"),
      v.literal("medium"),
      v.literal("high"),
    ),
  ),
  baseUrl: v.optional(v.string()),
});

const budgetsValidator = v.object({
  maxTurns: v.number(),
  maxToolCalls: v.number(),
  timeoutMs: v.number(),
  maxCostUsd: v.number(),
});

const configDiffItemValidator = v.object({
  field: v.string(),
  category: v.union(
    v.literal("model"),
    v.literal("prompt"),
    v.literal("execution"),
    v.literal("module"),
    v.literal("budget"),
  ),
  baselineValue: v.string(),
  challengerValue: v.string(),
});

const runMetricsValidator = v.object({
  elapsedMs: v.number(),
  modelCalls: v.number(),
  toolCalls: v.number(),
  inputTokens: v.union(v.number(), v.null()),
  outputTokens: v.union(v.number(), v.null()),
  cachedTokens: v.union(v.number(), v.null()),
  reasoningTokens: v.union(v.number(), v.null()),
  estimatedCostUsd: v.union(v.number(), v.null()),
});

const evalCheckValidator = v.object({
  id: v.string(),
  name: v.string(),
  category: v.union(
    v.literal("functional"),
    v.literal("ui"),
    v.literal("regression"),
    v.literal("security"),
  ),
  passed: v.boolean(),
  durationMs: v.number(),
  detail: v.string(),
});

const evaluationValidator = v.object({
  passed: v.boolean(),
  score: v.number(),
  totalChecks: v.number(),
  passedChecks: v.number(),
  evaluatorVersion: v.string(),
  summary: v.string(),
  checks: v.array(evalCheckValidator),
});

const evolutionTaskValidator = v.object({
  slug: v.string(), snapshotHash: v.string(), baseCommit: v.string(), evaluatorVersion: v.string(),
  evaluatorHash: v.string(), instructionsHash: v.string(), fingerprint: v.string(),
});
const evolutionScoreValidator = v.object({
  score: v.union(v.number(), v.null()), passed: v.union(v.boolean(), v.null()),
  totalChecks: v.union(v.number(), v.null()), passedChecks: v.union(v.number(), v.null()),
  elapsedMs: v.union(v.number(), v.null()), costUsd: v.union(v.number(), v.null()),
  toolCalls: v.union(v.number(),v.null()), modelCalls: v.union(v.number(),v.null()), inputTokens:v.union(v.number(),v.null()),
});
const evolutionTrialValidator = v.object({
  kind: v.union(v.literal("training"), v.literal("holdout")),
  module: v.optional(v.string()), proposalReason:v.optional(v.string()), status: v.union(v.literal("reserved"), v.literal("running"), v.literal("completed"), v.literal("failed"), v.literal("cancelled")),
  taskFingerprint: v.string(), incumbentFingerprint: v.string(), candidateFingerprint: v.optional(v.string()),
  baselineJson: v.optional(v.string()), candidateJson: v.optional(v.string()),
  experimentId: v.optional(v.id("experiments")), readToken: v.optional(v.string()),
  dispatchDeadline: v.number(), startedAt: v.optional(v.number()), completedAt: v.optional(v.number()),
  decision: v.optional(v.union(v.literal("accepted"),v.literal("rejected"),v.literal("inconclusive"),v.literal("validated"),v.literal("regressed"),v.literal("unchanged"))),
  reason: v.optional(v.string()), baseline: v.optional(evolutionScoreValidator), variant: v.optional(evolutionScoreValidator),
});
export default defineSchema({
  // Visitors guess which agent scored higher before the grades are shown.
  // One row per visitor and experiment, plus one running total to subscribe to.
  guesses: defineTable({
    experimentId: v.id("experiments"),
    visitor: v.string(),
    pick: v.union(v.literal("a"), v.literal("b"), v.literal("same")),
  }).index("by_experiment_visitor", ["experimentId", "visitor"]),
  guessTotals: defineTable({
    experimentId: v.id("experiments"),
    a: v.number(), b: v.number(), same: v.number(),
  }).index("by_experiment", ["experimentId"]),

  evolutionStudies: defineTable({
    guestOwnerId:v.optional(v.string()),
    status: v.union(v.literal("queued"),v.literal("running"),v.literal("completed"),v.literal("failed"),v.literal("cancelled")),
    runtimeFingerprint:v.string(), baselineJson: v.string(), championJson: v.string(), initialFingerprint: v.string(), championFingerprint: v.string(),
    training: evolutionTaskValidator, holdout: evolutionTaskValidator,
    trainingTaskSlug: v.string(), holdoutTaskSlug: v.string(),
    modules: v.array(v.string()), rounds: v.number(), budgetUsd: v.number(), reservedUsd: v.number(), pairReserveUsd: v.number(),
    objective: v.union(v.literal("correctness"),v.literal("cost"),v.literal("latency")), sandboxBackend:v.literal("daytona"),
    appOrigin: v.string(), trials: v.array(evolutionTrialValidator), createdAt: v.number(), updatedAt: v.number(),
    error: v.optional(v.string()), publishedAt:v.optional(v.number()),
  }).index("by_createdAt",["createdAt"]).index("by_status",["status"]).index("by_publishedAt",["publishedAt"]).index("by_guest_createdAt",["guestOwnerId","createdAt"]),

  harnesses: defineTable({
    name: v.string(),
    slug: v.string(),
    version: v.number(),
    parentHarnessId: v.optional(v.id("harnesses")),
    description: v.string(),
    systemPrompt: v.string(),
    model: modelConfigValidator,
    toolExecutionMode: v.union(v.literal("sequential"), v.literal("parallel")),
    enabledModules: v.array(v.string()),
    moduleOptionsJson: v.string(),
    budgets: budgetsValidator,
    createdAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_createdAt", ["createdAt"]),

  tasks: defineTable({
    slug: v.string(),
    title: v.string(),
    category: v.union(
      v.literal("react-ui-bugfix"),
      v.literal("docs-implementation"),
      v.literal("memory-followup"),
      v.literal("backend-regression"),
      v.literal("repo-navigation"),
      v.literal("custom"),
    ),
    difficulty: v.union(v.literal("intermediate"), v.literal("advanced")),
    description: v.string(),
    instructions: v.string(),
    workspaceDir: v.string(),
    graderDir: v.string(),
    baseCommit: v.string(),
    snapshotHash: v.string(),
    evaluatorVersion: v.string(),
    memoryFollowUpOf: v.optional(v.string()),
    recommendedModules: v.array(v.string()),
    createdAt: v.number(),
  }).index("by_slug", ["slug"]),

  experiments: defineTable({
    title: v.string(),
    taskId: v.id("tasks"),
    taskSlug: v.string(),
    baselineHarnessId: v.id("harnesses"),
    challengerHarnessId: v.id("harnesses"),
    sandboxBackend: v.union(
      v.literal("daytona"),
      v.literal("instabox"),
      v.literal("local-isolated"),
    ),
    runMode: v.union(v.literal("live"), v.literal("replay")),
    memoryMode: v.union(
      v.literal("cold"),
      v.literal("warm"),
      v.literal("held_out"),
    ),
    snapshotHash: v.string(),
    baseCommit: v.string(),
    evaluatorVersion: v.string(),
    changedVariables: v.array(configDiffItemValidator),
    multiVariableWarning: v.boolean(),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    orchestratorNote: v.optional(v.string()),
    // Explicit publication only for new seeded demos. Legacy seeded runs remain
    // visible; all custom tasks and unshared new experiments are private.
    publicDemo: v.optional(v.boolean()),
    guestOwnerId: v.optional(v.string()),
    readToken: v.optional(v.string()),
    cancelRequestedAt: v.optional(v.number()),
    leaseExpiresAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_public_createdAt", ["publicDemo", "createdAt"])
    .index("by_taskSlug", ["taskSlug", "createdAt"])
    .index("by_status", ["status"]),

  runs: defineTable({
    experimentId: v.id("experiments"),
    role: v.union(v.literal("baseline"), v.literal("challenger")),
    harnessId: v.id("harnesses"),
    harnessName: v.string(),
    harnessVersion: v.number(),
    modelLabel: v.string(),
    enabledModules: v.array(v.string()),
    sandboxBackend: v.union(
      v.literal("daytona"),
      v.literal("instabox"),
      v.literal("local-isolated"),
    ),
    sandboxId: v.optional(v.string()),
    previewUrl: v.optional(v.string()),
    previewAccessToken: v.optional(v.string()),
    status: v.union(
      v.literal("queued"),
      v.literal("provisioning"),
      v.literal("running"),
      v.literal("grading"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    metrics: runMetricsValidator,
    evaluation: v.optional(evaluationValidator),
    changedFiles: v.array(v.string()),
    diffPreview: v.optional(v.string()),
    uiSnapshotJson: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  })
    .index("by_experiment", ["experimentId"])
    .index("by_experiment_role", ["experimentId", "role"]),

  runEvents: defineTable({
    experimentId: v.id("experiments"),
    runId: v.id("runs"),
    seq: v.number(),
    timestamp: v.number(),
    kind: v.union(
      v.literal("lifecycle"),
      v.literal("thought"),
      v.literal("tool_start"),
      v.literal("tool_end"),
      v.literal("terminal"),
      v.literal("file_change"),
      v.literal("browser"),
      v.literal("memory"),
      v.literal("docs"),
      v.literal("eval"),
      v.literal("error"),
    ),
    title: v.string(),
    detail: v.string(),
    toolName: v.optional(v.string()),
    payloadJson: v.optional(v.string()),
  })
    .index("by_run_seq", ["runId", "seq"])
    .index("by_experiment", ["experimentId", "timestamp"]),

  memorySnapshots: defineTable({
    experimentId: v.id("experiments"),
    runId: v.id("runs"),
    namespace: v.string(),
    operation: v.union(v.literal("write"), v.literal("search")),
    provider: v.union(v.literal("supermemory"), v.literal("local")),
    summary: v.string(),
    resultCount: v.number(),
    timestamp: v.number(),
  })
    .index("by_experiment", ["experimentId", "timestamp"])
    .index("by_namespace", ["namespace", "timestamp"]),
  // One explicitly requested bounded model analysis per completed experiment.
  experimentDebriefs: defineTable({
    experimentId: v.id("experiments"),
    status: v.union(v.literal("pending"), v.literal("ready"), v.literal("unavailable")),
    requestedAt: v.number(),
    completedAt: v.optional(v.number()),
    resultJson: v.optional(v.string()),
  }).index("by_experiment", ["experimentId"]),
});
