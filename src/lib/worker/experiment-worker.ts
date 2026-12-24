import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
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
import {
  createSupermemoryAdapter,
  isSupermemoryConfigured,
} from "@/lib/partners/supermemory";
import type {
  CustomTaskInput,
  EvaluationResult,
  HarnessConfig,
  MemoryMode,
  RunMetrics,
  SandboxBackend,
  TaskManifest,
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
  customTask?: CustomTaskInput;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  appOrigin?: string;
}

async function materializeCustomTask(customTask: CustomTaskInput): Promise<{
  task: TaskManifest;
  tempWorkspaceDir: string;
  verifyCommand?: string;
}> {
  const title = customTask.title.trim() || "Custom Coding Task";
  const instructions = customTask.instructions.trim();
  if (!instructions) {
    throw new Error("Custom task instructions are required.");
  }

  const tempWorkspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-custom-"));
  await fs.writeFile(
    path.join(tempWorkspaceDir, "package.json"),
    JSON.stringify({ name: "custom-harness-task", version: "1.0.0", type: "module" }, null, 2),
    "utf8",
  );
  await fs.writeFile(
    path.join(tempWorkspaceDir, "TASK.md"),
    `# ${title}\n\n${instructions}\n`,
    "utf8",
  );

  if (customTask.starterFileName?.trim()) {
    const cleanName = customTask.starterFileName.trim().replace(/^\/+/, "");
    const target = path.resolve(tempWorkspaceDir, cleanName);
    if (target.startsWith(tempWorkspaceDir)) {
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, customTask.starterFileContent ?? "", "utf8");
    }
  }

  const hash = crypto
    .createHash("sha256")
    .update(`${title}\n${instructions}\n${customTask.starterFileName ?? ""}\n${customTask.starterFileContent ?? ""}`)
    .digest("hex")
    .slice(0, 12);

  const task: TaskManifest = {
    slug: `custom-${hash}`,
    title,
    category: "custom",
    difficulty: "intermediate",
    description: instructions.slice(0, 180),
    instructions,
    workspaceDir: tempWorkspaceDir,
    graderDir: "",
    baseCommit: "custom-snapshot",
    snapshotHash: hash,
    evaluatorVersion: customTask.verifyCommand?.trim()
      ? "custom-command@1.0.0"
      : "custom-workspace@1.0.0",
    recommendedModules: ["plan_mode", "goal_mode", "parallel_tools", "verification_loop"],
  };

  return {
    task,
    tempWorkspaceDir,
    verifyCommand: customTask.verifyCommand?.trim() || undefined,
  };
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

  let task: TaskManifest;
  let tempCustomDir: string | undefined;
  let customVerifyCommand: string | undefined;

  if (input.taskSlug === "custom" && input.customTask) {
    const materialized = await materializeCustomTask(input.customTask);
    task = materialized.task;
    tempCustomDir = materialized.tempWorkspaceDir;
    customVerifyCommand = materialized.verifyCommand;
  } else {
    const seeded = getTaskBySlug(input.taskSlug);
    if (!seeded) {
      throw new Error(`Unknown task slug: ${input.taskSlug}`);
    }
    task = seeded;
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
    memoryMode: input.memoryMode,
    appOrigin: input.appOrigin,
    multiVariableWarning: preflight.multiVariableWarning,
    controller,
    customVerifyCommand,
    tempCustomDir,
  });

  return { ...created, runPromise };
}

async function executeSingleAgentRun(params: {
  convex: ConvexHttpClient;
  experimentId: Id<"experiments">;
  runId: Id<"runs">;
  role: "baseline" | "challenger";
  harness: HarnessConfig;
  task: TaskManifest;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  appOrigin?: string;
  signal: AbortSignal;
  customVerifyCommand?: string;
}): Promise<{ metrics: RunMetrics; evaluation?: EvaluationResult; failed: boolean }> {
  const { convex, experimentId, runId, role, harness, task } = params;
  const startedAt = Date.now();
  let seq = 0;
  let sandbox: SandboxSession | null = null;
  const memoryNamespace = `exp:${experimentId}:${role}`;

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

  let lastSnapshotFingerprint = "";

  const computeFingerprint = (
    filesMap: Record<string, string>,
    unifiedDiff: string,
  ): string =>
    crypto
      .createHash("sha1")
      .update(JSON.stringify(filesMap) + "\n--\n" + unifiedDiff)
      .digest("hex");

  const readSeedWorkspaceSnapshot = async (): Promise<string | undefined> => {
    try {
      const entries = await fs.readdir(task.workspaceDir, { withFileTypes: true });
      const filesMap: Record<string, string> = {};
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (
          entry.name.startsWith(".") ||
          entry.name === "package.json" ||
          entry.name === "package-lock.json" ||
          entry.name === "TASK.md"
        ) {
          continue;
        }
        const text = await fs
          .readFile(path.join(task.workspaceDir, entry.name), "utf8")
          .catch(() => "");
        filesMap[entry.name] = text.slice(0, 45_000);
      }
      if (Object.keys(filesMap).length === 0) return undefined;
      lastSnapshotFingerprint = computeFingerprint(filesMap, "");
      return JSON.stringify({
        taskSlug: task.slug,
        updatedAt: Date.now(),
        files: filesMap,
        changedFiles: [],
        unifiedDiff: "",
      });
    } catch {
      return undefined;
    }
  };

  try {
    const seedUiSnapshot = await readSeedWorkspaceSnapshot();

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "provisioning",
      startedAt,
      ...(seedUiSnapshot ? { uiSnapshotJson: seedUiSnapshot } : {}),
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
      task.workspaceDir,
    );

    const captureWorkspaceSnapshot = async (
      force = false,
    ): Promise<{
      uiSnapshotJson?: string;
      changedFiles: string[];
      diffPreview?: string;
      hasHtmlPreview: boolean;
      changed: boolean;
    }> => {
      if (!sandbox) {
        return { changedFiles: [], hasHtmlPreview: false, changed: false };
      }
      try {
        const allFiles = await sandbox.listFiles();
        const filesMap: Record<string, string> = {};
        const priorityFiles = [
          "index.html",
          "board.mjs",
          "styles.css",
          "app.js",
          "main.js",
          "script.js",
          "spec-validator.mjs",
          "history.mjs",
        ];
        const uiExt = /\.(html?|css|m?js|jsx|tsx)$/i;
        const ordered = [
          ...priorityFiles.filter((f) => allFiles.includes(f)),
          ...allFiles.filter(
            (f) => !priorityFiles.includes(f) && uiExt.test(f) && !f.startsWith("."),
          ),
          ...allFiles.filter(
            (f) =>
              !priorityFiles.includes(f) &&
              !uiExt.test(f) &&
              f !== "package.json" &&
              f !== "package-lock.json" &&
              f !== "TASK.md" &&
              !f.startsWith("."),
          ),
        ].slice(0, 10);

        for (const rel of ordered) {
          const text = await sandbox.readFile(rel).catch(() => "");
          filesMap[rel] = text.slice(0, 45_000);
        }

        const diffSummary = await sandbox.getDiffSummary().catch(() => ({
          changedFiles: [] as string[],
          unifiedDiff: "",
        }));

        const hasHtmlPreview =
          task.slug === "react-kanban-bugfix" ||
          Object.entries(filesMap).some(
            ([name, body]) => /\.html?$/i.test(name) && body.trim().length > 0,
          );

        const trimmedDiff = diffSummary.unifiedDiff.slice(0, 16_000);
        const fingerprint = computeFingerprint(filesMap, trimmedDiff);
        const changed = force || fingerprint !== lastSnapshotFingerprint;
        if (changed) {
          lastSnapshotFingerprint = fingerprint;
        }

        const uiSnapshotJson = JSON.stringify({
          taskSlug: task.slug,
          updatedAt: Date.now(),
          files: filesMap,
          changedFiles: diffSummary.changedFiles,
          unifiedDiff: trimmedDiff,
        });

        return {
          uiSnapshotJson,
          changedFiles: diffSummary.changedFiles,
          diffPreview: diffSummary.unifiedDiff,
          hasHtmlPreview,
          changed,
        };
      } catch {
        return { changedFiles: [], hasHtmlPreview: false, changed: false };
      }
    };

    const initialSnap = await captureWorkspaceSnapshot(true);
    const livePreviewUrl =
      initialSnap.hasHtmlPreview && params.appOrigin
        ? `${params.appOrigin}/api/preview/${runId}`
        : sandbox.previewUrl;

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "running",
      sandboxId: sandbox.id,
      previewUrl: livePreviewUrl,
      uiSnapshotJson: initialSnap.uiSnapshotJson,
    });

    // Warm/Held-Out Supermemory Seeding (strictly isolated to this run's namespace)
    if (
      params.memoryMode !== "cold" &&
      harness.enabledModules.includes("supermemory") &&
      task.warmMemoryNotes &&
      task.warmMemoryNotes.length > 0 &&
      isSupermemoryConfigured()
    ) {
      try {
        const mem = createSupermemoryAdapter(memoryNamespace);
        for (const note of task.warmMemoryNotes) {
          await mem.save(note, {
            experimentId,
            role,
            taskSlug: task.slug,
            memoryMode: params.memoryMode,
          });
        }
        await pushEvent({
          kind: "memory",
          title: `Supermemory warm namespace seeded (${task.warmMemoryNotes.length} ADRs)`,
          detail: `Namespace ${memoryNamespace} (${params.memoryMode} mode) initialized with Session 1 project conventions.`,
          toolName: "memory_save",
        });
        await convex
          .mutation(api.experiments.recordMemorySnapshot, {
            experimentId,
            runId,
            namespace: memoryNamespace,
            operation: "write",
            provider: "supermemory",
            summary: `Seeded ${task.warmMemoryNotes.length} Session 1 ADRs (${params.memoryMode} mode)`,
            resultCount: task.warmMemoryNotes.length,
            timestamp: Date.now(),
          })
          .catch(() => {});
        // Allow brief indexing propagation before first agent search
        await new Promise((r) => setTimeout(r, 1500));
      } catch (err) {
        await pushEvent({
          kind: "memory",
          title: "Supermemory warm seeding failed",
          detail: err instanceof Error ? err.message : String(err),
          toolName: "memory_save",
        });
      }
    }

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
      taskInstructions: task.instructions,
      sandbox,
      livePreviewUrl,
      memoryNamespace,
      signal: params.signal,
      onEvent: pushEvent,
      onMetricsUpdate: pushLiveMetrics,
      onFileChanged: async () => {
        const snap = await captureWorkspaceSnapshot(false);
        if (snap.changed && snap.uiSnapshotJson) {
          await convex
            .mutation(api.experiments.updateRunState, {
              runId,
              status: "running",
              uiSnapshotJson: snap.uiSnapshotJson,
              changedFiles: snap.changedFiles,
              diffPreview: snap.diffPreview,
              ...(snap.hasHtmlPreview && params.appOrigin
                ? { previewUrl: `${params.appOrigin}/api/preview/${runId}` }
                : {}),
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
      title: `Running verification (${task.evaluatorVersion})`,
      detail:
        task.category === "custom"
          ? params.customVerifyCommand
            ? `Running custom verification command: ${params.customVerifyCommand}`
            : "Checking modified workspace artifacts."
          : "Exporting workspace outside sandbox and running deterministic verification checks.",
    });

    const finalSnap = await captureWorkspaceSnapshot();
    const diffSummary = {
      changedFiles: finalSnap.changedFiles,
      unifiedDiff: finalSnap.diffPreview ?? "",
    };
    const finalUiSnapshot = finalSnap.uiSnapshotJson;

    let evaluation: EvaluationResult;
    if (task.category === "custom") {
      if (params.customVerifyCommand) {
        const execRes = await sandbox.exec(params.customVerifyCommand, 25_000);
        const passed = execRes.exitCode === 0;
        evaluation = {
          passed,
          score: passed ? 1 : 0,
          totalChecks: 1,
          passedChecks: passed ? 1 : 0,
          evaluatorVersion: task.evaluatorVersion,
          summary: passed
            ? `Custom command passed (exit 0).`
            : `Custom command failed (exit ${execRes.exitCode}).`,
          checks: [
            {
              id: "custom-verify-cmd",
              name: params.customVerifyCommand,
              category: "functional",
              passed,
              durationMs: execRes.durationMs,
              detail: ([execRes.stdout, execRes.stderr].filter(Boolean).join("\n").slice(0, 400) || `exit ${execRes.exitCode}`),
            },
          ],
        };
      } else {
        const hasEdits = diffSummary.changedFiles.length > 0;
        evaluation = {
          passed: hasEdits,
          score: hasEdits ? 1 : 0,
          totalChecks: 1,
          passedChecks: hasEdits ? 1 : 0,
          evaluatorVersion: task.evaluatorVersion,
          summary: hasEdits
            ? `Agent produced ${diffSummary.changedFiles.length} modified file(s).`
            : "No workspace files were modified.",
          checks: [
            {
              id: "custom-artifacts",
              name: "Workspace artifacts modified",
              category: "functional",
              passed: hasEdits,
              durationMs: 0,
              detail: hasEdits
                ? `Changed: ${diffSummary.changedFiles.join(", ")}`
                : "No file changes detected",
            },
          ],
        };
      }
    } else {
      evaluation = await runIndependentGrader(task, sandbox);
    }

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
  task: TaskManifest;
  baseline: HarnessConfig;
  challenger: HarnessConfig;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  appOrigin?: string;
  multiVariableWarning: boolean;
  controller: AbortController;
  customVerifyCommand?: string;
  tempCustomDir?: string;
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
        task: params.task,
        sandboxBackend: params.sandboxBackend,
        memoryMode: params.memoryMode,
        appOrigin: params.appOrigin,
        signal: controller.signal,
        customVerifyCommand: params.customVerifyCommand,
      }),
      executeSingleAgentRun({
        convex,
        experimentId,
        runId: params.challengerRunId,
        role: "challenger",
        harness: params.challenger,
        task: params.task,
        sandboxBackend: params.sandboxBackend,
        memoryMode: params.memoryMode,
        appOrigin: params.appOrigin,
        signal: controller.signal,
        customVerifyCommand: params.customVerifyCommand,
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
    if (params.tempCustomDir) {
      await fs.rm(params.tempCustomDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
