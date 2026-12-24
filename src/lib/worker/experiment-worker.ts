import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { ConvexHttpClient } from "convex/browser";
import { createWorkerConvexClient, getWorkerToken } from "./convex-client";
import { allowLocalBackend } from "@/lib/security/operator-session";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { runPiAgent, type PiRunEventPayload } from "@/lib/agent/pi-runner";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import { importGitHubSnapshot } from "@/lib/workspace/github-snapshot";
import { runIndependentGrader } from "@/lib/grader/runner";
import { computeHarnessDiff } from "@/lib/modules/registry";
import { DaytonaSandboxSession, isDaytonaConfigured } from "@/lib/partners/daytona";
import { InstaboxSandboxSession, isInstaboxConfigured } from "@/lib/partners/instabox";
import { LocalIsolatedSandbox } from "@/lib/partners/local-sandbox";
import {
  buildPreflightPlan,
  executeMastraPairedRace,
} from "@/lib/partners/mastra";
import type { SandboxSession } from "@/lib/partners/sandbox";
import { selectPriorMemoryLanes, type PriorLaneMemory, type PriorMemoryLanes } from "@/lib/partners/prior-memory";
import { captureRedactedError, redactSensitiveText } from "@/lib/partners/sentry";
import { type ProviderKeys, requestKeyForProvider, redactRequestKeys } from "@/lib/security/provider-keys";
import {
  seedProjectMemory,
  importPriorRunMemory,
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
  if (!allowLocalBackend()) throw new Error("Local execution requires explicit trusted development opt-in.");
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
  publishDemo?: boolean;
  providerKeys?: ProviderKeys;
  memorySource?: { experimentId: string; readToken: string };
  evolutionStudy?: { studyId: Id<"evolutionStudies">; index: number };
  guestOwnerId?: string;
}

async function authorizePriorMemory(
  convex: ConvexHttpClient, input: LaunchExperimentInput, task: TaskManifest,
): Promise<PriorMemoryLanes> {
  if (!input.memorySource) return {};
  if (input.publishDemo || input.memoryMode === "cold" || !task.memoryFollowUpOf) {
    throw new Error("Prior-run memory requires a related, private warm or held-out task.");
  }
  const source = await convex.query(api.experiments.getExperimentLiveState, {
    experimentId: input.memorySource.experimentId as Id<"experiments">,
    readToken: input.memorySource.readToken,
  }).catch(() => null);
  return selectPriorMemoryLanes(source, task.memoryFollowUpOf, {
    baseline: input.baseline.enabledModules,
    challenger: input.challenger.enabledModules,
  });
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

  if (title.length > 160 || instructions.length > 20_000 ||
      (customTask.starterFileContent?.length ?? 0) > 200_000 ||
      (customTask.verifyCommand?.length ?? 0) > 1000) {
    throw new Error("Custom task is too large.");
  }

  const tempWorkspaceDir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-custom-"));
  try {
    let baseCommit = "custom-snapshot";
    let snapshotHash: string;
    let sourceDescription = "";
    if (customTask.githubRepo) {
      if (customTask.starterFileName?.trim() || customTask.starterFileContent?.trim()) {
        throw new Error("Select a GitHub snapshot OR a custom starter file, not both.");
      }
      const imported = await importGitHubSnapshot(customTask.githubRepo, tempWorkspaceDir);
      baseCommit = imported.commitSha;
      snapshotHash = imported.snapshotHash;
      sourceDescription = `GitHub ${imported.repository} @ ${baseCommit.slice(0, 10)} · ${imported.files} files. `;
    } else {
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
        const cleanName = customTask.starterFileName.trim();
        if (cleanName.split("/").some((part) => !part || part === "." || part === ".." ||
          /[\\:\u0000-\u001f]/.test(part) || /^(?:\.git|\.env(?:\..*)?|graders|node_modules|\.next)$/i.test(part)) ||
          ["package.json", "TASK.md"].includes(cleanName)) {
          throw new Error("Unsafe or reserved starter file path.");
        }
        const target = path.resolve(tempWorkspaceDir, cleanName);
        if (!target.startsWith(tempWorkspaceDir + path.sep)) throw new Error("Starter file path escapes workspace.");
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, customTask.starterFileContent ?? "", { encoding: "utf8", flag: "wx" });
      }
      snapshotHash = crypto.createHash("sha256")
        .update(JSON.stringify([title, instructions, customTask.starterFileName ?? "", customTask.starterFileContent ?? ""]))
        .digest("hex");
    }

    const experimentHash = crypto.createHash("sha256")
      .update(JSON.stringify([snapshotHash, instructions, customTask.verifyCommand?.trim() ?? ""]))
      .digest("hex").slice(0, 16);
    const task: TaskManifest = {
      slug: `custom-${experimentHash}`,
      title,
      category: "custom",
      difficulty: "intermediate",
      description: sourceDescription + instructions.slice(0, 180),
      instructions,
      workspaceDir: tempWorkspaceDir,
      graderDir: "",
      baseCommit,
      snapshotHash,
      evaluatorVersion: customTask.verifyCommand?.trim()
        ? "custom-command@1.0.0"
        : "custom-ungraded@1.0.0",
      recommendedModules: ["plan_mode", "goal_mode", "parallel_tools", "verification_loop"],
    };
    return {
      task,
      tempWorkspaceDir,
      verifyCommand: customTask.verifyCommand?.trim() || undefined,
    };
  } catch (error) {
    await fs.rm(tempWorkspaceDir, { recursive: true, force: true });
    throw error;
  }
}

export async function launchLiveExperiment(input: LaunchExperimentInput): Promise<{
  experimentId: Id<"experiments">;
  baselineRunId: Id<"runs">;
  challengerRunId: Id<"runs">;
  runPromise: Promise<void>;
  privateReadToken?: string;
  manageToken?: string;
}> {
  if (activeControllers.size >= MAX_CONCURRENT_EXPERIMENTS) {
    throw new Error(
      `Bounded concurrency limit reached (${MAX_CONCURRENT_EXPERIMENTS} active experiments). Wait for a run to finish or cancel one.`,
    );
  }

  const convex = createWorkerConvexClient();
  if (input.sandboxBackend === "local-isolated" && !allowLocalBackend()) throw new Error("Local execution disabled.");
  const readToken = crypto.randomBytes(32).toString("base64url");
  const baselinePreviewToken = crypto.randomBytes(32).toString("base64url");
  const challengerPreviewToken = crypto.randomBytes(32).toString("base64url");
  const publicDemo = input.publishDemo === true && input.taskSlug !== "custom";
  let task: TaskManifest;
  let tempCustomDir: string | undefined;
  let customVerifyCommand: string | undefined;

  try {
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

  const priorMemory = await authorizePriorMemory(convex, input, task);
  // Do not persist or forward the source read capability beyond authorization.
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
    publicDemo,
    readToken,
    baselinePreviewToken,
    challengerPreviewToken,
    evolutionStudy: input.evolutionStudy,
    guestOwnerId: input.guestOwnerId,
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
    priorMemory,
    providerKeys: input.providerKeys,
    appOrigin: input.appOrigin,
    baselinePreviewToken: publicDemo ? undefined : baselinePreviewToken,
    challengerPreviewToken: publicDemo ? undefined : challengerPreviewToken,
    multiVariableWarning: preflight.multiVariableWarning,
    controller,
    customVerifyCommand,
    tempCustomDir,
  });

  return { ...created, runPromise, privateReadToken: publicDemo ? undefined : readToken, manageToken: readToken };
  } catch (err) {
    if (tempCustomDir) await fs.rm(tempCustomDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

async function executeSingleAgentRun(params: {
  convex: ConvexHttpClient;
  experimentId: Id<"experiments">;
  runId: Id<"runs">;
  role: "baseline" | "challenger";
  harness: HarnessConfig;
  providerKey?: string;
  task: TaskManifest;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  priorMemory?: PriorLaneMemory;
  appOrigin?: string;
  previewToken?: string;
  signal: AbortSignal;
  customVerifyCommand?: string;
  onSequence?: (seq: number) => void;
}): Promise<{ metrics: RunMetrics; evaluation?: EvaluationResult; failed: boolean }> {
  const { convex, experimentId, runId, role, harness, task } = params;
  const startedAt = Date.now();
  let seq = 0;
  let sandbox: SandboxSession | null = null;
  const memoryNamespace = `exp:${experimentId}:${role}`;
  const hostedPreviewUrl = params.appOrigin
    ? `${params.appOrigin}/api/preview/${runId}${params.previewToken ? "?previewToken=" + encodeURIComponent(params.previewToken) : ""}`
    : undefined;
  const sanitizeLog = (value: string) => {
    let text = params.previewToken ? value.split(params.previewToken).join("[REDACTED]") : value;
    if (params.providerKey) text = text.split(params.providerKey).join("[REDACTED]");
    return redactSensitiveText(text);
  };

  const scrubKey = (value: string) => params.providerKey ? value.split(params.providerKey).join("[REDACTED]") : value;
  const pushEvent = async (ev: PiRunEventPayload) => {
    seq += 1;
    params.onSequence?.(seq);
    await convex
      .mutation(api.experiments.appendRunEvents, {
        events: [
          {
            experimentId,
            runId,
            seq,
            timestamp: Date.now(),
            kind: ev.kind,
            title: sanitizeLog(ev.title).slice(0, 240),
            detail: sanitizeLog(ev.detail).slice(0, 8000),
            toolName: ev.toolName,
            // Never persist raw credentials/capability URLs inside event payloads.
            payloadJson: ev.payloadJson ? sanitizeLog(ev.payloadJson).slice(0, 8000) : undefined,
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
        filesMap[entry.name] = scrubKey(text).slice(0, 45_000);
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

    if (params.signal.aborted) throw new Error("Experiment cancelled before sandbox provisioning.");
    try {
      sandbox = await createSandbox(
        params.sandboxBackend,
        experimentId,
        role,
        task.workspaceDir,
      );
    } catch (error) {
      if (params.sandboxBackend === "daytona" || params.sandboxBackend === "instabox") {
        await pushEvent({
          kind: "lifecycle",
          title: `${params.sandboxBackend} sandbox provisioning failed`,
          detail: "The sandbox provisioning call did not complete successfully.",
        });
      }
      throw error;
    }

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
          filesMap[rel] = scrubKey(text).slice(0, 45_000);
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

        const trimmedDiff = scrubKey(diffSummary.unifiedDiff).slice(0, 16_000);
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
          diffPreview: scrubKey(diffSummary.unifiedDiff),
          hasHtmlPreview,
          changed,
        };
      } catch {
        return { changedFiles: [], hasHtmlPreview: false, changed: false };
      }
    };

    const initialSnap = await captureWorkspaceSnapshot(true);
    const livePreviewUrl =
      initialSnap.hasHtmlPreview ? hostedPreviewUrl : undefined;

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: "running",
      sandboxId: sandbox.id,
      previewUrl: livePreviewUrl,
      uiSnapshotJson: initialSnap.uiSnapshotJson,
    });
    if (params.sandboxBackend === "daytona" || params.sandboxBackend === "instabox") {
      await pushEvent({
        kind: "lifecycle",
        title: `${params.sandboxBackend} sandbox provisioned`,
        detail: "Sandbox creation and initial workspace snapshot completed.",
      });
    }

    // An actual completed previous model session takes precedence over the
    // provided archival fixture, which is merely a controlled test setup.
    if (params.priorMemory && harness.enabledModules.includes("supermemory")) {
      const imported = await importPriorRunMemory({
        namespace: memoryNamespace,
        authorizedSourceNamespace: params.priorMemory.namespace,
        sourceRunId: params.priorMemory.runId,
        query: task.instructions.slice(0, 1500),
        signal: params.signal,
      });
      const provenance = `Imported ${imported.noteCount} retrievable notes from prior live ${role} run ${params.priorMemory.runId}, then verified indexing and recall in this fresh namespace.`;
      await pushEvent({ kind: "memory", title: "Supermemory previous-run recall verified", detail: provenance, toolName: "memory_search" });
      await convex.mutation(api.experiments.recordMemorySnapshot, {
        experimentId, runId, namespace: memoryNamespace, operation: "write", provider: "supermemory",
        summary: provenance, resultCount: imported.noteCount, timestamp: Date.now(),
      });
    } else if (
      params.memoryMode !== "cold" &&
      harness.enabledModules.includes("supermemory") &&
      task.warmMemoryNotes &&
      task.warmMemoryNotes.length > 0 &&
      isSupermemoryConfigured()
    ) {
      const seeded = await seedProjectMemory({
        namespace: memoryNamespace,
        notes: task.warmMemoryNotes,
        metadata: { experimentId, role, taskSlug: task.slug, memoryMode: params.memoryMode },
        signal: params.signal,
      });
      await pushEvent({
        kind: "memory",
        title: `Supermemory archive indexed and recalled (${seeded.noteCount} ADRs)`,
        detail: "A provided session archive was seeded into this lane's fresh namespace and searchable recall was confirmed before the measured run.",
        toolName: "memory_save",
      });
      await convex.mutation(api.experiments.recordMemorySnapshot, {
        experimentId,
        runId,
        namespace: memoryNamespace,
        operation: "write",
        provider: "supermemory",
        summary: `Seeded and recalled ${seeded.noteCount} provided archive ADRs (${params.memoryMode} mode).`,
        resultCount: seeded.noteCount,
        timestamp: Date.now(),
      });
    } else if (params.memoryMode !== "cold" &&
      harness.enabledModules.includes("supermemory") &&
      task.warmMemoryNotes && task.warmMemoryNotes.length > 0) {
      throw new Error("Supermemory is unavailable; cannot perform the requested warm comparison.");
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
      providerKey: params.providerKey,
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
              ...(snap.hasHtmlPreview && hostedPreviewUrl
                ? { previewUrl: hostedPreviewUrl }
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
            summary: sanitizeLog(op.summary).slice(0, 2000),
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

    let evaluation: EvaluationResult | undefined;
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
        await pushEvent({
          kind: "eval",
          title: "No independent evaluator configured",
          detail: "Workspace changes are shown as artifacts, not a verified correctness score.",
        });
      }
    } else {
      evaluation = await runIndependentGrader(task, sandbox, { signal: params.signal });
    }

    if (evaluation) {
      await pushEvent({
        kind: "eval",
        title: evaluation.passed
          ? `Verification PASSED (${evaluation.passedChecks}/${evaluation.totalChecks})`
          : `Verification FAILED (${evaluation.passedChecks}/${evaluation.totalChecks})`,
        detail: evaluation.summary,
      });
    }

    const finalStatus =
      params.signal.aborted ? "cancelled" : result.stoppedReason === "error" || evaluation?.checks.some(c => c.id === "grader-error") ? "failed" : "completed";

    await convex.mutation(api.experiments.updateRunState, {
      runId,
      status: finalStatus,
      metrics: result.metrics,
      evaluation,
      changedFiles: diffSummary.changedFiles,
      diffPreview: scrubKey(diffSummary.unifiedDiff),
      uiSnapshotJson: finalUiSnapshot,
      errorMessage: result.errorMessage ? sanitizeLog(result.errorMessage) : undefined,
      completedAt: Date.now(),
    });

    return {
      metrics: result.metrics,
      evaluation,
      failed: finalStatus !== "completed",
    };
  } catch (err) {
    const msg = sanitizeLog(err instanceof Error ? err.message : String(err));
    captureRedactedError(params.providerKey ? new Error(msg) : err, { experimentId, role });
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
  priorMemory?: PriorMemoryLanes;
  providerKeys?: ProviderKeys;
  appOrigin?: string;
  baselinePreviewToken?: string;
  challengerPreviewToken?: string;
  multiVariableWarning: boolean;
  controller: AbortController;
  customVerifyCommand?: string;
  tempCustomDir?: string;
}): Promise<void> {
  const { convex, experimentId, controller } = params;
  let pollBusy = false;
  let pollFailures = 0;
  const poll = setInterval(async () => {
    if (pollBusy || controller.signal.aborted) return;
    pollBusy = true;
    try {
      const control = await convex.query(api.experiments.getWorkerControl, { experimentId, workerToken: getWorkerToken() });
      pollFailures = 0;
      if (control.shouldStop) controller.abort();
    } catch {
      // Fail closed after repeated authorization/network failure.
      if (++pollFailures >= 3) controller.abort();
    } finally {
      pollBusy = false;
    }
  }, 1500);
  const hardStop = setTimeout(() => controller.abort(), 265_000);
  let baselineSequence = 0;
  async function recordMastraOutcome(ok: boolean) {
    await convex.mutation(api.experiments.appendRunEvents, {
      events: [{
        experimentId,
        runId: params.baselineRunId,
        seq: ++baselineSequence,
        timestamp: Date.now(),
        kind: "lifecycle",
        title: ok ? "Mastra paired workflow completed" : "Mastra paired workflow failed",
        detail: ok ? "Mastra executed the paired lane and comparison workflow." :
          "The paired orchestration call failed; this does not establish provider or grading success.",
      }],
    }).catch(() => {});
  }
  try {
    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId,
      status: "running",
      startedAt: Date.now(),
    });

    const { baseResult, chalResult, synthesis } = await executeMastraPairedRace({
      baseline: () => executeSingleAgentRun({
        convex,
        experimentId,
        runId: params.baselineRunId,
        role: "baseline",
        onSequence: seq => { baselineSequence = seq; },
        harness: params.baseline,
        providerKey: requestKeyForProvider(params.providerKeys, params.baseline.model.provider),
        task: params.task,
        sandboxBackend: params.sandboxBackend,
        memoryMode: params.memoryMode,
        priorMemory: params.priorMemory?.baseline,
        appOrigin: params.appOrigin,
        previewToken: params.baselinePreviewToken,
        signal: controller.signal,
        customVerifyCommand: params.customVerifyCommand,
      }),
      challenger: () => executeSingleAgentRun({
        convex,
        experimentId,
        runId: params.challengerRunId,
        role: "challenger",
        harness: params.challenger,
        providerKey: requestKeyForProvider(params.providerKeys, params.challenger.model.provider),
        task: params.task,
        sandboxBackend: params.sandboxBackend,
        memoryMode: params.memoryMode,
        priorMemory: params.priorMemory?.challenger,
        appOrigin: params.appOrigin,
        previewToken: params.challengerPreviewToken,
        signal: controller.signal,
        customVerifyCommand: params.customVerifyCommand,
      }),
      multiVariableWarning: params.multiVariableWarning,
    }).catch(async error => {
      await recordMastraOutcome(false);
      throw error;
    });
    await recordMastraOutcome(true);

    if (controller.signal.aborted) {
      await convex.mutation(api.experiments.updateExperimentStatus, {
        experimentId,
        status: "cancelled",
        orchestratorNote: "Experiment stopped; cancellation or worker deadline reached. Sandbox cleanup attempted.",
        completedAt: Date.now(),
      });
      return;
    }

    const status =
      baseResult.failed && chalResult.failed ? "failed" : "completed";

    await convex.mutation(api.experiments.updateExperimentStatus, {
      experimentId,
      status,
      orchestratorNote: `${synthesis.headline} (${synthesis.caveat})`,
      completedAt: Date.now(),
    });
  } catch (err) {
    captureRedactedError(params.providerKeys ? new Error(redactRequestKeys(err instanceof Error ? err.message : String(err), params.providerKeys)) : err, { experimentId });
    await convex
      .mutation(api.experiments.updateExperimentStatus, {
        experimentId,
        status: "failed",
        orchestratorNote: redactSensitiveText(redactRequestKeys(err instanceof Error ? err.message : String(err), params.providerKeys)).slice(0, 400),
        completedAt: Date.now(),
      })
      .catch(() => {});
  } finally {
    clearInterval(poll);
    clearTimeout(hardStop);
    activeControllers.delete(experimentId);
    if (params.tempCustomDir) {
      await fs.rm(params.tempCustomDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}
