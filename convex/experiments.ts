import { v } from "convex/values";
import { mutation, query } from "./_generated/server";

const modelConfigArg = v.object({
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

const budgetsArg = v.object({
  maxTurns: v.number(),
  maxToolCalls: v.number(),
  timeoutMs: v.number(),
  maxCostUsd: v.number(),
});

const configDiffArg = v.object({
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

const runMetricsArg = v.object({
  elapsedMs: v.number(),
  modelCalls: v.number(),
  toolCalls: v.number(),
  inputTokens: v.union(v.number(), v.null()),
  outputTokens: v.union(v.number(), v.null()),
  cachedTokens: v.union(v.number(), v.null()),
  reasoningTokens: v.union(v.number(), v.null()),
  estimatedCostUsd: v.union(v.number(), v.null()),
});

const evaluationArg = v.object({
  passed: v.boolean(),
  score: v.number(),
  totalChecks: v.number(),
  passedChecks: v.number(),
  evaluatorVersion: v.string(),
  summary: v.string(),
  checks: v.array(
    v.object({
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
    }),
  ),
});

export const upsertTask = mutation({
  args: {
    slug: v.string(),
    title: v.string(),
    category: v.union(
      v.literal("react-ui-bugfix"),
      v.literal("docs-implementation"),
      v.literal("memory-followup"),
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
  },
  returns: v.id("tasks"),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("tasks")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (existing) {
      await ctx.db.patch("tasks", existing._id, {
        title: args.title,
        description: args.description,
        instructions: args.instructions,
        snapshotHash: args.snapshotHash,
        evaluatorVersion: args.evaluatorVersion,
        recommendedModules: args.recommendedModules,
      });
      return existing._id;
    }
    return await ctx.db.insert("tasks", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const createHarnessVersion = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    version: v.number(),
    parentHarnessId: v.optional(v.id("harnesses")),
    description: v.string(),
    systemPrompt: v.string(),
    model: modelConfigArg,
    toolExecutionMode: v.union(v.literal("sequential"), v.literal("parallel")),
    enabledModules: v.array(v.string()),
    moduleOptionsJson: v.string(),
    budgets: budgetsArg,
  },
  returns: v.id("harnesses"),
  handler: async (ctx, args) => {
    return await ctx.db.insert("harnesses", {
      ...args,
      createdAt: Date.now(),
    });
  },
});

export const createExperimentWithRuns = mutation({
  args: {
    title: v.string(),
    taskId: v.id("tasks"),
    taskSlug: v.string(),
    baselineHarnessId: v.id("harnesses"),
    baselineHarnessName: v.string(),
    baselineHarnessVersion: v.number(),
    baselineModelLabel: v.string(),
    baselineModules: v.array(v.string()),
    challengerHarnessId: v.id("harnesses"),
    challengerHarnessName: v.string(),
    challengerHarnessVersion: v.number(),
    challengerModelLabel: v.string(),
    challengerModules: v.array(v.string()),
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
    changedVariables: v.array(configDiffArg),
    multiVariableWarning: v.boolean(),
    orchestratorNote: v.optional(v.string()),
  },
  returns: v.object({
    experimentId: v.id("experiments"),
    baselineRunId: v.id("runs"),
    challengerRunId: v.id("runs"),
  }),
  handler: async (ctx, args) => {
    const now = Date.now();
    const experimentId = await ctx.db.insert("experiments", {
      title: args.title,
      taskId: args.taskId,
      taskSlug: args.taskSlug,
      baselineHarnessId: args.baselineHarnessId,
      challengerHarnessId: args.challengerHarnessId,
      sandboxBackend: args.sandboxBackend,
      runMode: args.runMode,
      memoryMode: args.memoryMode,
      snapshotHash: args.snapshotHash,
      baseCommit: args.baseCommit,
      evaluatorVersion: args.evaluatorVersion,
      changedVariables: args.changedVariables,
      multiVariableWarning: args.multiVariableWarning,
      status: "queued",
      orchestratorNote: args.orchestratorNote,
      createdAt: now,
    });

    const emptyMetrics = {
      elapsedMs: 0,
      modelCalls: 0,
      toolCalls: 0,
      inputTokens: null,
      outputTokens: null,
      cachedTokens: null,
      reasoningTokens: null,
      estimatedCostUsd: null,
    };

    const baselineRunId = await ctx.db.insert("runs", {
      experimentId,
      role: "baseline",
      harnessId: args.baselineHarnessId,
      harnessName: args.baselineHarnessName,
      harnessVersion: args.baselineHarnessVersion,
      modelLabel: args.baselineModelLabel,
      enabledModules: args.baselineModules,
      sandboxBackend: args.sandboxBackend,
      status: "queued",
      metrics: emptyMetrics,
      changedFiles: [],
    });

    const challengerRunId = await ctx.db.insert("runs", {
      experimentId,
      role: "challenger",
      harnessId: args.challengerHarnessId,
      harnessName: args.challengerHarnessName,
      harnessVersion: args.challengerHarnessVersion,
      modelLabel: args.challengerModelLabel,
      enabledModules: args.challengerModules,
      sandboxBackend: args.sandboxBackend,
      status: "queued",
      metrics: emptyMetrics,
      changedFiles: [],
    });

    return { experimentId, baselineRunId, challengerRunId };
  },
});

export const updateExperimentStatus = mutation({
  args: {
    experimentId: v.id("experiments"),
    status: v.union(
      v.literal("queued"),
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    orchestratorNote: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const patch: Record<string, unknown> = { status: args.status };
    if (args.orchestratorNote !== undefined) patch.orchestratorNote = args.orchestratorNote;
    if (args.startedAt !== undefined) patch.startedAt = args.startedAt;
    if (args.completedAt !== undefined) patch.completedAt = args.completedAt;
    await ctx.db.patch("experiments", args.experimentId, patch);
    return null;
  },
});

export const updateRunState = mutation({
  args: {
    runId: v.id("runs"),
    status: v.union(
      v.literal("queued"),
      v.literal("provisioning"),
      v.literal("running"),
      v.literal("grading"),
      v.literal("completed"),
      v.literal("failed"),
      v.literal("cancelled"),
    ),
    sandboxId: v.optional(v.string()),
    previewUrl: v.optional(v.string()),
    metrics: v.optional(runMetricsArg),
    evaluation: v.optional(evaluationArg),
    changedFiles: v.optional(v.array(v.string())),
    diffPreview: v.optional(v.string()),
    uiSnapshotJson: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const patch: Record<string, unknown> = { status: args.status };
    if (args.sandboxId !== undefined) patch.sandboxId = args.sandboxId;
    if (args.previewUrl !== undefined) patch.previewUrl = args.previewUrl;
    if (args.metrics !== undefined) patch.metrics = args.metrics;
    if (args.evaluation !== undefined) patch.evaluation = args.evaluation;
    if (args.changedFiles !== undefined) patch.changedFiles = args.changedFiles;
    if (args.diffPreview !== undefined) patch.diffPreview = args.diffPreview;
    if (args.uiSnapshotJson !== undefined) patch.uiSnapshotJson = args.uiSnapshotJson;
    if (args.errorMessage !== undefined) patch.errorMessage = args.errorMessage;
    if (args.startedAt !== undefined) patch.startedAt = args.startedAt;
    if (args.completedAt !== undefined) patch.completedAt = args.completedAt;
    await ctx.db.patch("runs", args.runId, patch);
    return null;
  },
});

export const appendRunEvents = mutation({
  args: {
    events: v.array(
      v.object({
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
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    for (const ev of args.events) {
      await ctx.db.insert("runEvents", ev);
    }
    return null;
  },
});

export const recordMemorySnapshot = mutation({
  args: {
    experimentId: v.id("experiments"),
    runId: v.id("runs"),
    namespace: v.string(),
    operation: v.union(v.literal("write"), v.literal("search")),
    provider: v.union(v.literal("supermemory"), v.literal("local")),
    summary: v.string(),
    resultCount: v.number(),
    timestamp: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.db.insert("memorySnapshots", args);
    return null;
  },
});

export const listRecentExperiments = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(args.limit ?? 20, 50);
    const experiments = await ctx.db
      .query("experiments")
      .withIndex("by_createdAt")
      .order("desc")
      .take(cap);

    return await Promise.all(
      experiments.map(async (exp) => {
        const runs = await ctx.db
          .query("runs")
          .withIndex("by_experiment", (q) => q.eq("experimentId", exp._id))
          .take(4);
        return {
          ...exp,
          baselineRun: runs.find((r) => r.role === "baseline") ?? null,
          challengerRun: runs.find((r) => r.role === "challenger") ?? null,
        };
      }),
    );
  },
});

export const getExperimentLiveState = query({
  args: { experimentId: v.id("experiments") },
  handler: async (ctx, args) => {
    const experiment = await ctx.db.get("experiments", args.experimentId);
    if (!experiment) return null;

    const runs = await ctx.db
      .query("runs")
      .withIndex("by_experiment", (q) => q.eq("experimentId", args.experimentId))
      .take(4);

    const baselineRun = runs.find((r) => r.role === "baseline") ?? null;
    const challengerRun = runs.find((r) => r.role === "challenger") ?? null;

    const baselineEvents = baselineRun
      ? await ctx.db
          .query("runEvents")
          .withIndex("by_run_seq", (q) => q.eq("runId", baselineRun._id))
          .order("asc")
          .take(250)
      : [];

    const challengerEvents = challengerRun
      ? await ctx.db
          .query("runEvents")
          .withIndex("by_run_seq", (q) => q.eq("runId", challengerRun._id))
          .order("asc")
          .take(250)
      : [];

    const memoryOps = await ctx.db
      .query("memorySnapshots")
      .withIndex("by_experiment", (q) => q.eq("experimentId", args.experimentId))
      .order("asc")
      .take(100);

    return {
      experiment,
      baselineRun,
      challengerRun,
      baselineEvents,
      challengerEvents,
      memoryOps,
    };
  },
});

export const getRunPreviewSnapshot = query({
  args: { runId: v.id("runs") },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) return null;
    const exp = await ctx.db.get("experiments", run.experimentId);
    return {
      taskSlug: exp?.taskSlug ?? "",
      uiSnapshotJson: run.uiSnapshotJson ?? null,
    };
  },
});
