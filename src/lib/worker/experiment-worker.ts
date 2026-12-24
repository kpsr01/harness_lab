import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { runPiAgent, type PiRunEventPayload } from "@/lib/agent/pi-runner";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import { runIndependentGrader } from "@/lib/grader/runner";
import { computeHarnessDiff } from "@/lib/modules/registry";
import { DaytonaSandboxSession, isDaytonaConfigured } from "@/lib/partners/daytona";
import { InstaboxSandboxSession, isInstaboxConfigured } from "@/lib/partners/instabox";
import { LocalIsolatedSandbox } from "@/lib/partners/local-sandbox";
import {
  buildPreflightPlan,
  synthesizeExperimentComparison,
} from "@/lib/partners/mastra";
import type { SandboxSession } from "@/lib/partners/sandbox";
import { captureRedactedError } from "@/lib/partners/sentry";
import type {
  EvaluationResult,
  HarnessConfig,
  MemoryMode,
  RunMetrics,
  SandboxBackend,
} from "@/lib/types/harness";

import {
  activeControllers,
  cancelRunningExperiment,
  getActiveExperimentCount,
  MAX_CONCURRENT_EXPERIMENTS,
} from "./state";

export { cancelRunningExperiment, getActiveExperimentCount };

function getConvexClient(): ConvexHttpClient {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) {
    throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
  }
  return new ConvexHttpClient(url);
}

async function createSandbox(
  backend: SandboxBackend,
  experimentId: string,
  role: "baseline" | "challenger",
  sourceWorkspaceDir: string,
): Promise<SandboxSession> {
  if (backend === "daytona") {
    if (!isDaytonaConfigured()) {
      throw new Error(
        "DAYTONA_API_KEY is not configured. Select 'local-isolated' or configure DAYTONA_API_KEY.",
      );
    }
    return await DaytonaSandboxSession.create({
      experimentId,
      role,
      sourceWorkspaceDir,
    });
  }
  if (backend === "instabox") {
    if (!isInstaboxConfigured()) {
      throw new Error(
        "INSTABOX_API_KEY is not configured. Select 'local-isolated' or configure INSTABOX_API_KEY.",
      );
    }
    return await InstaboxSandboxSession.create({
      experimentId,
      role,
      sourceWorkspaceDir,
    });
  }
  return await LocalIsolatedSandbox.create({
    experimentId,
    role,
    sourceWorkspaceDir,
  });
}

export interface LaunchExperimentInput {
  title?: string;
  taskSlug: string;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
}

export async function launchLiveExperiment(input: LaunchExperimentInput): Promise<{
  experimentId: Id<"experiments">;
  baselineRunId: Id<"runs">;
  challengerRunId: Id<"runs">;
  runPromise: Promise<void>;
}> {
  if (activeControllers.size >= MAX_CONCURRENT_EXPERIMENTS) {
    throw new Error(
      `Bounded concurrency limit reached (${MAX_CONCURRENT_EXPERIMENTS} active experiments). Wait for a run to finish or cancel one.`,
    );
  }

  const task = getTaskBySlug(input.taskSlug);
  if (!task) {
    throw new Error(`Unknown task slug: ${input.taskSlug}`);
  }

  const convex = getConvexClient();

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
    memoryFollowUpOf: task.memoryFollowUpOf,
    recommendedModules: task.recommendedModules,
  });

  const baselineHarnessId = await convex.mutation(
    api.experiments.createHarnessVersion,
    {
      name: input.baseline.name,
      slug: input.baseline.slug,
      version: input.baseline.version,
      description: input.baseline.description,
      systemPrompt: input.baseline.systemPrompt,
      model: input.baseline.model,
      toolExecutionMode: input.baseline.toolExecutionMode,
      enabledModules: input.baseline.enabledModules,
      moduleOptionsJson: JSON.stringify(input.baseline.moduleOptions),
      budgets: input.baseline.budgets,
    },
  );

  const challengerHarnessId = await convex.mutation(
    api.experiments.createHarnessVersion,
    {
      name: input.challenger.name,
      slug: input.challenger.slug,
      version: input.challenger.version,
      parentHarnessId: baselineHarnessId,
      description: input.challenger.description,
      systemPrompt: input.challenger.systemPrompt,
      model: input.challenger.model,
      toolExecutionMode: input.challenger.toolExecutionMode,
      enabledModules: input.challenger.enabledModules,
      moduleOptionsJson: JSON.stringify(input.challenger.moduleOptions),
      budgets: input.challenger.budgets,
    },
  );

  const changedVariables = computeHarnessDiff(input.baseline, input.challenger);
  const preflight = buildPreflightPlan({
    taskSlug: task.slug,
    sandboxBackend: input.sandboxBackend,
    changedVariables,
  });

  const created = await convex.mutation(api.experiments.createExperimentWithRuns, {
    title: input.title?.trim() || `${task.title} — ${input.baseline.name} vs ${input.challenger.name}`,
    taskId,
    taskSlug: task.slug,
    baselineHarnessId,
    baselineHarnessName: input.baseline.name,
    baselineHarnessVersion: input.baseline.version,
    baselineModelLabel: `${input.baseline.model.provider}/${input.baseline.model.modelId}`,
    baselineModules: input.baseline.enabledModules,
    challengerHarnessId,
    challengerHarnessName: input.challenger.name,
    challengerHarnessVersion: input.challenger.version,
    challengerModelLabel: `${input.challenger.model.provider}/${input.challenger.model.modelId}`,
    challengerModules: input.challenger.enabledModules,
    sandboxBackend: input.sandboxBackend,
    runMode: "live",
    memoryMode: input.memoryMode,
    snapshotHash: task.snapshotHash,
    baseCommit: task.baseCommit,
    evaluatorVersion: task.evaluatorVersion,
    changedVariables,
    multiVariableWarning: preflight.multiVariableWarning,
    orchestratorNote: preflight.note,
  });

  const controller = new AbortController();
  activeControllers.set(created.experimentId, controller);

  const runPromise = executePairedRunsInBackground({
    convex,
    experimentId: created.experimentId,
    baselineRunId: created.baselineRunId,
    challengerRunId: created.challengerRunId,
    task,
    baseline: input.baseline,
    challenger: input.challenger,
    sandboxBackend: input.sandboxBackend,
    multiVariableWarning: preflight.multiVariableWarning,
    controller,
  });

  return { ...created, runPromise };
}

async function executeSingleAgentRun(params: {
  convex: ConvexHttpClient;
  experimentId: Id<"experiments">;
  runId: Id<"runs">;
  role: "baseline" | "challenger";
  harness: HarnessConfig;
  taskSlug: string;
  taskInstructions: string;
  sourceWorkspaceDir: string;
  sandboxBackend: SandboxBackend;
  signal: AbortSignal;
}): Promise<{ metrics: RunMetrics; evaluation?: EvaluationResult; failed: boolean }> {
  const { convex, experimentId, runId, role, harness } = params;
  const task = getTaskBySlug(params.taskSlug)!;
  const startedAt = Date.now();
  let seq = 0;
  let sandbox: SandboxSession | null = null;

  const pushEvent = async (ev: PiRunEventPayload) => {
    seq += 1;
    await convex
      .mutation(api.experiments.appendRunEvents, {
        events: [
          {
            experimentId,
            runId,
            seq,
            timestamp: Date.now(),
            kind: ev.kind,
            title: ev.title,
            detail: ev.detail,
            toolName: ev.toolName,
            payloadJson: ev.payloadJson,
          },
        ],
      })
      .catch(() => {});
  };

  try {
    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "provisioning",
      startedAt,
    });

    await pushEvent({
      kind: "lifecycle",
      title: `Provisioning ${params.sandboxBackend} sandbox`,
      detail: `Starting fresh isolated workspace from snapshot ${task.snapshotHash}`,
    });

    sandbox = await createSandbox(
      params.sandboxBackend,
      experimentId,
      role,
      params.sourceWorkspaceDir,
    );

    const captureUiSnapshot = async (): Promise<string | undefined> => {
      if (!sandbox) return undefined;
      if (params.taskSlug !== "react-kanban-bugfix") return undefined;
      try {
        const [boardJs, stylesCss] = await Promise.all([
          sandbox.readFile("board.mjs").catch(() => ""),
          sandbox.readFile("styles.css").catch(() => ""),
        ]);
        return JSON.stringify({
          taskSlug: params.taskSlug,
          updatedAt: Date.now(),
          files: { "board.mjs": boardJs, "styles.css": stylesCss },
        });
      } catch {
        return undefined;
      }
    };

    const initialUiSnapshot = await captureUiSnapshot();

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "running",
      sandboxId: sandbox.id,
      previewUrl: sandbox.previewUrl,
      uiSnapshotJson: initialUiSnapshot,
    });

    let lastMetricsPush = 0;
    const pushLiveMetrics = async (metrics: RunMetrics) => {
      const now = Date.now();
      if (now - lastMetricsPush < 250) return;
      lastMetricsPush = now;
      await convex
        .mutation(api.experiments.updateRunState, {
          runId,
          status: "running",
          metrics,
        })
        .catch(() => {});
    };

    const result = await runPiAgent({
      experimentId,
      role,
      harness,
      taskInstructions: params.taskInstructions,
      sandbox,
      memoryNamespace: `exp:${experimentId}:${role}`,
      signal: params.signal,
      onEvent: pushEvent,
      onMetricsUpdate: pushLiveMetrics,
      onFileChanged: async () => {
        const snap = await captureUiSnapshot();
        if (snap) {
          await convex
            .mutation(api.experiments.updateRunState, {
              runId,
              status: "running",
              uiSnapshotJson: snap,
            })
            .catch(() => {});
        }
      },
      onMemoryOp: async (op) => {
        await convex
          .mutation(api.experiments.recordMemorySnapshot, {
            experimentId,
            runId,
            namespace: op.namespace,
            operation: op.operation,
            provider: op.provider,
            summary: op.summary,
            resultCount: op.resultCount,
            timestamp: Date.now(),
          })
          .catch(() => {});
      },
    });

    if (params.signal.aborted || result.stoppedReason === "aborted") {
      await convex.mutation(api.experiments.updateRunState, {
        runId,
        status: "cancelled",
        metrics: result.metrics,
        completedAt: Date.now(),
      });
      return { metrics: result.metrics, failed: true };
    }

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "grading",
      metrics: result.metrics,
    });

    await pushEvent({
      kind: "eval",
      title: `Running independent hidden grader (${task.evaluatorVersion})`,
      detail: "Exporting workspace outside sandbox and running deterministic verification checks.",
    });

    const [diffSummary, evaluation, finalUiSnapshot] = await Promise.all([
      sandbox.getDiffSummary(),
      runIndependentGrader(task, sandbox),
      captureUiSnapshot(),
    ]);

    await pushEvent({
      kind: "eval",
      title: evaluation.passed
        ? `Verification PASSED (${evaluation.passedChecks}/${evaluation.totalChecks})`
        : `Verification FAILED (${evaluation.passedChecks}/${evaluation.totalChecks})`,
      detail: evaluation.summary,
    });

    const finalStatus =
      result.stoppedReason === "error" ? "failed" : "completed";

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: finalStatus,
      metrics: result.metrics,
      evaluation,
      changedFiles: diffSummary.changedFiles,
      diffPreview: diffSummary.unifiedDiff,
      uiSnapshotJson: finalUiSnapshot,
      errorMessage: result.errorMessage,
      completedAt: Date.now(),
    });

    return {
      metrics: result.metrics,
      evaluation,
      failed: finalStatus === "failed",
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    captureRedactedError(err, { experimentId, role });
    await pushEvent({
      kind: "error",
      title: "Run failed",
      detail: msg,
    });
    const fallbackMetrics: RunMetrics = {
      elapsedMs: Date.now() - startedAt,
      modelCalls: 0,
      toolCalls: 0,
      inputTokens: null,
      outputTokens: null,
      cachedTokens: null,
      reasoningTokens: null,
      estimatedCostUsd: null,
    };
    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: params.signal.aborted ? "cancelled" : "failed",
      metrics: fallbackMetrics,
      errorMessage: msg,
      completedAt: Date.now(),
    });
    return { metrics: fallbackMetrics, failed: true };
  } finally {
    if (sandbox) {
      await sandbox.destroy().catch(() => {});
    }
  }
}

async function executePairedRunsInBackground(params: {
  convex: ConvexHttpClient;
  experimentId: Id<"experiments">;
  baselineRunId: Id<"runs">;
  challengerRunId: Id<"runs">;
  task: ReturnType<typeof getTaskBySlug> & object;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  sandboxBackend: SandboxBackend;
  multiVariableWarning: boolean;
  controller: AbortController;
}): Promise<void> {
  const { convex, experimentId, controller } = params;
  try {
    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId,
      status: "running",
      startedAt: Date.now(),
    });

    const [baseResult, chalResult] = await Promise.all([
      executeSingleAgentRun({
        convex,
        experimentId,
        runId: params.baselineRunId,
        role: "baseline",
        harness: params.baseline,
        taskSlug: params.task.slug,
        taskInstructions: params.task.instructions,
        sourceWorkspaceDir: params.task.workspaceDir,
        sandboxBackend: params.sandboxBackend,
        signal: controller.signal,
      }),
      executeSingleAgentRun({
        convex,
        experimentId,
        runId: params.challengerRunId,
        role: "challenger",
        harness: params.challenger,
        taskSlug: params.task.slug,
        taskInstructions: params.task.instructions,
        sourceWorkspaceDir: params.task.workspaceDir,
        sandboxBackend: params.sandboxBackend,
        signal: controller.signal,
      }),
    ]);

    if (controller.signal.aborted) {
      await convex.mutation(api.experiments.updateExperimentStatus, {
        experimentId,
        status: "cancelled",
        orchestratorNote: "Experiment cancelled by user; isolated sandboxes cleaned up.",
        completedAt: Date.now(),
      });
      return;
    }

    const synthesis = synthesizeExperimentComparison({
      baselineMetrics: baseResult.metrics,
      challengerMetrics: chalResult.metrics,
      baselineEval: baseResult.evaluation,
      challengerEval: chalResult.evaluation,
      multiVariableWarning: params.multiVariableWarning,
    });

    const status =
      baseResult.failed && chalResult.failed ? "failed" : "completed";

    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId,
      status,
      orchestratorNote: `${synthesis.headline} (${synthesis.caveat})`,
      completedAt: Date.now(),
    });
  } catch (err) {
    captureRedactedError(err, { experimentId });
    await convex
      .mutation(api.experiments.updateExperimentStatus, {
        experimentId,
        status: "failed",
        orchestratorNote: err instanceof Error ? err.message : String(err),
        completedAt: Date.now(),
      })
      .catch(() => {});
  } finally {
    activeControllers.delete(experimentId);
  }
}
