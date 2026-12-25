import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { requireWorkerToken, sameToken, workerTokenArg } from "./workerAuth";

const ACTIVE_LIMIT = 2;
const WORKER_LEASE_MS = 330_000;
// Only reviewed legacy *live* runs remain visible during the access-control
// migration. Operators can replace this allowlist or explicitly publish future
// seeded demonstrations; custom tasks are always private.
const reviewedLegacyIds = new Set([
  "j574101v9qd404jcyq927063y18mpp6w",
  "j57b8p1s3mvxpzpscs8grxt8dd8mpcss",
]);

function isPublicDemo(exp: Doc<"experiments">): boolean {
  const legacy = process.env.HARNESS_LAB_PUBLIC_LEGACY_IDS;
  const approvedLegacy = legacy === undefined
    ? reviewedLegacyIds.has(exp._id)
    : legacy.split(",").map(id => id.trim()).includes(exp._id);
  return exp.runMode === "live" && !exp.taskSlug.startsWith("custom-") && exp.taskSlug !== "custom" &&
    (exp.publicDemo === true || (exp.publicDemo === undefined && !exp.readToken &&
      approvedLegacy && (exp.status === "completed" || exp.status === "failed" || exp.status === "cancelled")));
}

export function canReadExperiment(exp: Doc<"experiments">, readToken?: string): boolean {
  return isPublicDemo(exp) || sameToken(exp.readToken, readToken);
}

function redactPublicText(value: string): string {
  return value
    .replace(/(?:sk-|gh[pousr]_|github_pat_|ibk_)[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{20,}/g, "[REDACTED]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+/gi, "$1[REDACTED]")
    .replace(/((?:previewToken|readToken|workerToken|api[_-]?key|access[_-]?token|secret|password)["']?\s*[:=]\s*["']?)[^\s"',&<>]+/gi, "$1[REDACTED]")
    .replace(/([?&](?:token|signature|previewToken|readToken|api_key|key)=)[^\s"'&#<>]+/gi, "$1[REDACTED]");
}

function omitExperimentCapabilities(exp: Doc<"experiments">) {
  const { readToken: _readToken, guestOwnerId: _owner, ...rest } = exp;
  if (!isPublicDemo(exp)) return rest;
  return {
    ...rest,
    title: redactPublicText(rest.title),
    orchestratorNote: rest.orchestratorNote ? redactPublicText(rest.orchestratorNote) : undefined,
    changedVariables: rest.changedVariables.map(diff => ({
      ...diff,
      baselineValue: redactPublicText(diff.baselineValue),
      challengerValue: redactPublicText(diff.challengerValue),
    })),
  };
}

function omitRunCapabilities(run: Doc<"runs"> | null, publicRead = false) {
  if (!run) return null;
  const { previewAccessToken: _previewToken, ...rest } = run;
  if (!publicRead) return rest;
  return {
    ...rest,
    harnessName: redactPublicText(rest.harnessName),
    previewUrl: rest.previewUrl?.split("?")[0]?.split("#")[0],
    errorMessage: rest.errorMessage ? redactPublicText(rest.errorMessage) : undefined,
    diffPreview: rest.diffPreview ? redactPublicText(rest.diffPreview) : undefined,
    uiSnapshotJson: rest.uiSnapshotJson ? redactPublicText(rest.uiSnapshotJson) : undefined,
    evaluation: rest.evaluation ? {
      ...rest.evaluation,
      summary: redactPublicText(rest.evaluation.summary),
      checks: rest.evaluation.checks.map(check => ({ ...check, detail: redactPublicText(check.detail) })),
    } : undefined,
  };
}

function publicHarness(harness: Doc<"harnesses"> | null, publicRead: boolean) {
  if (!harness || !publicRead) return harness;
  const { baseUrl: _baseUrl, ...model } = harness.model;
  return {
    ...harness,
    model,
    name: redactPublicText(harness.name),
    description: redactPublicText(harness.description),
    systemPrompt: redactPublicText(harness.systemPrompt),
    moduleOptionsJson: redactPublicText(harness.moduleOptionsJson),
  };
}

function publicEvent(event: Doc<"runEvents">, publicRead: boolean) {
  if (!publicRead) return event;
  return {
    ...event,
    title: redactPublicText(event.title),
    detail: redactPublicText(event.detail),
    payloadJson: event.payloadJson ? redactPublicText(event.payloadJson) : undefined,
  };
}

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

function stableValue(value:unknown):string {
  if(value&&typeof value==="object"&&!Array.isArray(value))
    return "{"+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+":"+stableValue(v)).join(",")+"}";
  if(Array.isArray(value)) return "["+value.map(stableValue).join(",")+"]";
  return JSON.stringify(value);
}

export const upsertTask = mutation({
  args: {
    workerToken: workerTokenArg,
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
  },
  returns: v.id("tasks"),
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const { workerToken: _workerToken, ...taskArgs } = args;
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
      ...taskArgs,
      createdAt: Date.now(),
    });
  },
});

export const createHarnessVersion = mutation({
  args: {
    workerToken: workerTokenArg,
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
    requireWorkerToken(args.workerToken);
    const { workerToken: _workerToken, ...harnessArgs } = args;
    return await ctx.db.insert("harnesses", {
      ...harnessArgs,
      createdAt: Date.now(),
    });
  },
});

export const createExperimentWithRuns = mutation({
  args: {
    workerToken: workerTokenArg,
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
    publicDemo: v.optional(v.boolean()),
    readToken: v.optional(v.string()),
    baselinePreviewToken: v.optional(v.string()),
    challengerPreviewToken: v.optional(v.string()),
    evolutionStudy: v.optional(v.object({ studyId:v.id("evolutionStudies"), index:v.number() })),
    guestOwnerId: v.optional(v.string()),
  },
  returns: v.object({
    experimentId: v.id("experiments"),
    baselineRunId: v.id("runs"),
    challengerRunId: v.id("runs"),
  }),
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const now = Date.now();
    if (args.runMode !== "live") throw new Error("Replays must reference existing experiments.");
    if (!args.readToken || args.readToken.length < 32 || !args.baselinePreviewToken || !args.challengerPreviewToken) throw new Error("Missing experiment read capabilities.");
    if (args.publicDemo && args.taskSlug.startsWith("custom-")) throw new Error("Custom tasks cannot be published.");
    if(args.guestOwnerId!==undefined && !/^[A-Za-z0-9_-]{32}$/.test(args.guestOwnerId)) throw new Error("Invalid visitor identity.");
    const linkedStudy = args.evolutionStudy ? await ctx.db.get("evolutionStudies",args.evolutionStudy.studyId) : null;
    const linkedTrial = args.evolutionStudy && linkedStudy ? linkedStudy.trials[args.evolutionStudy.index] : undefined;
    if(args.evolutionStudy){
      if(!linkedStudy||linkedStudy.status!=="running"||args.evolutionStudy.index!==linkedStudy.trials.length-1||
        linkedTrial?.status!=="reserved"||!linkedTrial.startedAt||linkedTrial.experimentId||
        !linkedTrial.candidateFingerprint||linkedTrial.dispatchDeadline<=now||args.publicDemo||args.memoryMode!=="cold"||args.sandboxBackend!=="daytona")
        throw new Error("Evolution reservation is stale or cancelled.");
      const frozen=linkedTrial.kind==="training"?linkedStudy.training:linkedStudy.holdout;
      if(args.taskSlug!==frozen.slug||args.snapshotHash!==frozen.snapshotHash||args.baseCommit!==frozen.baseCommit||args.evaluatorVersion!==frozen.evaluatorVersion)
        throw new Error("Evolution task snapshot mismatch.");
      // The server worker is authorized but must still use the exactly reserved immutable configs.
      for(const [id,json] of [[args.baselineHarnessId,linkedTrial.baselineJson],[args.challengerHarnessId,linkedTrial.candidateJson]] as const){
        const saved=await ctx.db.get("harnesses",id), expected=json?JSON.parse(json):null;
        if(!saved||!expected||saved.name!==expected.name||saved.slug!==expected.slug||saved.version!==expected.version||
          saved.systemPrompt!==expected.systemPrompt||JSON.stringify(saved.enabledModules)!==JSON.stringify(expected.enabledModules)||
          stableValue(saved.model)!==stableValue(expected.model)||stableValue(saved.budgets)!==stableValue(expected.budgets)||
          saved.toolExecutionMode!==expected.toolExecutionMode||saved.moduleOptionsJson!==JSON.stringify(expected.moduleOptions))
          throw new Error("Evolution harness reservation mismatch.");
      }
    }
    const active = [
      ...await ctx.db.query("experiments").withIndex("by_status", q => q.eq("status", "queued")).order("desc").take(50),
      ...await ctx.db.query("experiments").withIndex("by_status", q => q.eq("status", "running")).order("desc").take(50),
    ];
    const activeFresh = active.filter(exp => (exp.leaseExpiresAt ?? exp.createdAt + WORKER_LEASE_MS) > now && exp.runMode === "live");
    if (activeFresh.length >= ACTIVE_LIMIT) throw new Error("Global experiment concurrency limit reached.");
    const leaseExpiresAt = now + WORKER_LEASE_MS;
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
      publicDemo: args.publicDemo === true,
      readToken: args.readToken,
      guestOwnerId: linkedStudy?.guestOwnerId ?? args.guestOwnerId,
      leaseExpiresAt,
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
      previewAccessToken: args.baselinePreviewToken,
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
      previewAccessToken: args.challengerPreviewToken,
      harnessName: args.challengerHarnessName,
      harnessVersion: args.challengerHarnessVersion,
      modelLabel: args.challengerModelLabel,
      enabledModules: args.challengerModules,
      sandboxBackend: args.sandboxBackend,
      status: "queued",
      metrics: emptyMetrics,
      changedFiles: [],
    });

    if(linkedStudy && linkedTrial && args.evolutionStudy){
      const trials=[...linkedStudy.trials];
      trials[args.evolutionStudy.index]={...linkedTrial,status:"running",experimentId,readToken:args.readToken};
      await ctx.db.patch("evolutionStudies",linkedStudy._id,{trials,updatedAt:now});
    }
    await ctx.scheduler.runAt(leaseExpiresAt, internal.experiments.expireExperiment, { experimentId });
    return { experimentId, baselineRunId, challengerRunId };
  },
});

export const updateExperimentStatus = mutation({
  args: {
    workerToken: workerTokenArg,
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
    requireWorkerToken(args.workerToken);
    const exp = await ctx.db.get("experiments", args.experimentId);
    if (!exp) throw new Error("Experiment not found.");
    if (["cancelled", "completed", "failed"].includes(exp.status)) return null;
    const patch: Record<string, unknown> = { status: exp.cancelRequestedAt && args.status !== "running" ? "cancelled" : args.status };
    if (args.orchestratorNote !== undefined) patch.orchestratorNote = args.orchestratorNote;
    if (args.startedAt !== undefined) patch.startedAt = args.startedAt;
    if (args.completedAt !== undefined) patch.completedAt = args.completedAt;
    await ctx.db.patch("experiments", args.experimentId, patch);
    return null;
  },
});

export const updateRunState = mutation({
  args: {
    workerToken: workerTokenArg,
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
    requireWorkerToken(args.workerToken);
    const run = await ctx.db.get("runs", args.runId);
    if (!run) throw new Error("Run not found.");
    if (["completed", "failed", "cancelled"].includes(run.status)) return null;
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
    workerToken: workerTokenArg,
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
    requireWorkerToken(args.workerToken);
    if (args.events.length > 100) throw new Error("Event batch too large.");
    for (const ev of args.events) {
      const run = await ctx.db.get("runs", ev.runId);
      const exp = await ctx.db.get("experiments", ev.experimentId);
      if (!run || run.experimentId !== ev.experimentId || !exp || ["completed", "failed", "cancelled"].includes(exp.status)) continue;
      await ctx.db.insert("runEvents", ev);
    }
    return null;
  },
});

export const recordMemorySnapshot = mutation({
  args: {
    workerToken: workerTokenArg,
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
    requireWorkerToken(args.workerToken);
    const { workerToken: _workerToken, ...snapshot } = args;
    await ctx.db.insert("memorySnapshots", snapshot);
    return null;
  },
});

export const requestCancellation = mutation({
  args: { workerToken: workerTokenArg, experimentId: v.id("experiments"), operator:v.optional(v.boolean()), guestOwnerId:v.optional(v.string()) },
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const exp = await ctx.db.get("experiments", args.experimentId);
    if (!exp || !["queued", "running"].includes(exp.status)) return false;
    if (args.operator !== true && (!args.guestOwnerId || exp.guestOwnerId !== args.guestOwnerId)) return false;
    if (!exp.cancelRequestedAt) await ctx.db.patch("experiments", exp._id, { cancelRequestedAt: Date.now() });
    return true;
  },
});

export const getWorkerControl = query({
  args: { workerToken: workerTokenArg, experimentId: v.id("experiments") },
  handler: async (ctx, args) => {
    requireWorkerToken(args.workerToken);
    const exp = await ctx.db.get("experiments", args.experimentId);
    return { shouldStop: !exp || Boolean(exp.cancelRequestedAt) ||
      !["queued", "running"].includes(exp.status) || Boolean(exp.leaseExpiresAt && exp.leaseExpiresAt <= Date.now()) };
  },
});

// A scheduled internal mutation survives a crashed Vercel worker. Provider-side
// resource TTLs handle sandboxes left behind after a crash.
export const expireExperiment = internalMutation({
  args: { experimentId: v.id("experiments") },
  handler: async (ctx, args) => {
    const exp = await ctx.db.get("experiments", args.experimentId);
    if (!exp || !["queued", "running"].includes(exp.status)) return;
    const status = exp.cancelRequestedAt ? "cancelled" : "failed";
    const now = Date.now();
    await ctx.db.patch("experiments", exp._id, {
      status,
      completedAt: now,
      orchestratorNote: status === "cancelled" ? "Cancellation recovered after worker lease expired." : "Worker lease expired; this experiment did not complete.",
    });
    const runs = await ctx.db.query("runs").withIndex("by_experiment", q => q.eq("experimentId", exp._id)).take(4);
    for (const run of runs) {
      if (!["completed", "failed", "cancelled"].includes(run.status)) {
        await ctx.db.patch("runs", run._id, { status, completedAt: now, errorMessage: "Worker lease expired." });
      }
    }
  },
});

export const listRecentExperiments = query({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.max(1, Math.min(Math.floor(args.limit ?? 20), 50));
    // New private optimization trials should not crowd out judge-facing
    // records. Query the public index directly and add only reviewed legacy
    // IDs, never scan the latest private records to find public ones.
    const published = await ctx.db.query("experiments")
      .withIndex("by_public_createdAt", q => q.eq("publicDemo", true))
      .order("desc").take(cap);
    const legacyIds = process.env.HARNESS_LAB_PUBLIC_LEGACY_IDS === undefined
      ? Array.from(reviewedLegacyIds)
      : process.env.HARNESS_LAB_PUBLIC_LEGACY_IDS.split(",").map(id=>id.trim()).filter(Boolean).slice(0,50);
    const legacy = await Promise.all(legacyIds.map(id => {
      const normalized = ctx.db.normalizeId("experiments", id);
      return normalized ? ctx.db.get("experiments", normalized) : null;
    }));
    const byId = new Map<string, Doc<"experiments">>();
    for (const exp of [...published, ...legacy]) if (exp && isPublicDemo(exp)) byId.set(exp._id, exp);
    const experiments = Array.from(byId.values()).sort((a,b) => b.createdAt-a.createdAt).slice(0,cap);
    return await Promise.all(
      experiments.map(async (exp) => {
        const runs = await ctx.db
          .query("runs")
          .withIndex("by_experiment", (q) => q.eq("experimentId", exp._id))
          .take(4);
        return {
          ...omitExperimentCapabilities(exp),
          baselineRun: omitRunCapabilities(runs.find((r) => r.role === "baseline") ?? null, true),
          challengerRun: omitRunCapabilities(runs.find((r) => r.role === "challenger") ?? null, true),
        };
      }),
    );
  },
});

export const getExperimentLiveState = query({
  args: { experimentId: v.id("experiments"), readToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const experiment = await ctx.db.get("experiments", args.experimentId);
    if (!experiment || !canReadExperiment(experiment, args.readToken)) return null;

    const publicRead = isPublicDemo(experiment);
    const runs = await ctx.db
      .query("runs")
      .withIndex("by_experiment", (q) => q.eq("experimentId", args.experimentId))
      .take(4);

    const baselineRun = runs.find((r) => r.role === "baseline") ?? null;
    const challengerRun = runs.find((r) => r.role === "challenger") ?? null;

    // Subscribe to the latest window so long-running experiments never appear
    // to freeze once they pass the first 250 events. Older windows remain
    // available through a separately authorized, bounded query.
    const recentEvents = async (run: Doc<"runs"> | null) => {
      const rows = run
        ? await ctx.db.query("runEvents")
          .withIndex("by_run_seq", q => q.eq("runId", run._id))
          .order("desc").take(251)
        : [];
      const latest = rows.slice(0, 250).reverse();
      return {
        events: latest.map(ev => publicEvent(ev, publicRead)),
        window: {
          hasOlder: rows.length > 250,
          oldestSeq: latest[0]?.seq ?? null,
          newestSeq: latest.at(-1)?.seq ?? null,
        },
      };
    };
    const baselineWindow = await recentEvents(baselineRun);
    const challengerWindow = await recentEvents(challengerRun);

    const memoryOps = await ctx.db
      .query("memorySnapshots")
      .withIndex("by_experiment", (q) => q.eq("experimentId", args.experimentId))
      .order("asc")
      .take(100);

    return {
      experiment: omitExperimentCapabilities(experiment),
      baselineRun: omitRunCapabilities(baselineRun, publicRead),
      challengerRun: omitRunCapabilities(challengerRun, publicRead),
      baselineHarness: publicHarness(await ctx.db.get("harnesses", experiment.baselineHarnessId), publicRead),
      challengerHarness: publicHarness(await ctx.db.get("harnesses", experiment.challengerHarnessId), publicRead),
      baselineEvents: baselineWindow.events,
      challengerEvents: challengerWindow.events,
      baselineEventWindow: baselineWindow.window,
      challengerEventWindow: challengerWindow.window,
      memoryOps: publicRead ? memoryOps.map(op => ({ ...op, summary: redactPublicText(op.summary) })) : memoryOps,
    };
  },
});

/** Read only earlier events from an experiment you can already access. This
 * avoids loading a large trace into every reactive update. The cursor is an
 * exclusive per-run sequence number; pass the oldest loaded one next. */
export const getExperimentEventsPage = query({
  args: {
    experimentId: v.id("experiments"),
    readToken: v.optional(v.string()),
    role: v.union(v.literal("baseline"), v.literal("challenger")),
    beforeSeq: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const exp = await ctx.db.get("experiments", args.experimentId);
    if (!exp || !canReadExperiment(exp, args.readToken)) return null;
    const run = await ctx.db.query("runs").withIndex("by_experiment_role", q =>
      q.eq("experimentId", exp._id).eq("role", args.role)).first();
    if (!run) return { events: [], hasOlder: false, nextBeforeSeq: null };
    const cap = Math.max(1, Math.min(Math.floor(args.limit ?? 100), 100));
    const cursor = args.beforeSeq;
    if (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 0)) {
      throw new Error("Invalid trace cursor.");
    }
    const rows = await ctx.db.query("runEvents")
      .withIndex("by_run_seq", q => cursor === undefined
        ? q.eq("runId", run._id)
        : q.eq("runId", run._id).lt("seq", cursor))
      .order("desc").take(cap + 1);
    const selected = rows.slice(0, cap);
    return {
      events: selected.reverse().map(ev => publicEvent(ev, isPublicDemo(exp))),
      hasOlder: rows.length > cap,
      nextBeforeSeq: rows.length > cap ? selected[0]?.seq ?? null : null,
    };
  },
});

export const getRunPreviewSnapshot = query({
  args: { runId: v.id("runs"), previewToken: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const run = await ctx.db.get("runs", args.runId);
    if (!run) return null;
    const exp = await ctx.db.get("experiments", run.experimentId);
    if (!exp || (!isPublicDemo(exp) && !sameToken(run.previewAccessToken, args.previewToken))) return null;
    return {
      taskSlug: exp?.taskSlug ?? "",
      uiSnapshotJson: run.uiSnapshotJson ? (isPublicDemo(exp) ? redactPublicText(run.uiSnapshotJson) : run.uiSnapshotJson) : null,
    };
  },
});
