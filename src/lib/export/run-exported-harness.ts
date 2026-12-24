import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { runPiAgent } from "@/lib/agent/pi-runner";
import { DaytonaSandboxSession } from "@/lib/partners/daytona";
import { MODULE_REGISTRY } from "@/lib/modules/registry";
import type { HarnessConfig } from "@/lib/types/harness";

/** The CLI reuses production Pi runtime, partner tools, middleware and budgets. */
export async function runExportedHarness(
  harness: HarnessConfig,
  args: string[],
) {
  const [workspaceArg, task, outputArg] = args;
  if (!workspaceArg || !task || !outputArg) {
    throw new Error("Usage: node harness.mjs <workspace> <task-prompt> <new-output-directory>");
  }
  const providerKey = harness.model.provider === "anthropic"
    ? process.env.ANTHROPIC_API_KEY
    : harness.model.provider === "openai"
      ? process.env.OPENAI_API_KEY
      : process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!providerKey?.trim()) throw new Error("Configure the selected model provider API key before starting this runner.");
  if (!process.env.DAYTONA_API_KEY?.trim()) throw new Error("DAYTONA_API_KEY is required for disposable remote execution.");
  for (const moduleId of harness.enabledModules) {
    const definition = MODULE_REGISTRY[moduleId];
    if (!definition) throw new Error(`Unknown harness module: ${moduleId}`);
    for (const variable of definition.envVarsRequired) {
      if (!process.env[variable]) throw new Error(`Missing required credential for ${definition.name}: ${variable}`);
    }
  }
  const workspace = await fs.realpath(workspaceArg);
  const output = path.resolve(outputArg);
  if (output === workspace || output.startsWith(workspace + path.sep)) {
    throw new Error("Choose an output directory outside the input workspace.");
  }
  await fs.mkdir(output, { recursive: false });
  const staging = await fs.mkdtemp(path.join(os.tmpdir(), "harness-export-"));
  const exclude = (name: string) => /^(?:\.env(?:$|\.)|\.git$|\.npmrc$|\.ssh$|node_modules$|\.next$|\.venv$)/i.test(name) || /\.(?:key|pem|p12|pfx)$/i.test(name);
  async function copyTree(from: string, to: string) {
    await fs.mkdir(to, { recursive: true });
    for (const file of await fs.readdir(from, { withFileTypes: true })) {
      if (exclude(file.name)) continue;
      const source = path.join(from, file.name);
      const dest = path.join(to, file.name);
      if (file.isDirectory()) await copyTree(source, dest);
      else if (file.isFile()) await fs.copyFile(source, dest);
    }
  }
  let sandbox: DaytonaSandboxSession | undefined;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    await copyTree(workspace, staging);
    const id = `export-${crypto.randomUUID()}`;
    sandbox = await DaytonaSandboxSession.create({
      experimentId: id, role: "challenger", sourceWorkspaceDir: staging,
    });
    const result = await runPiAgent({
      experimentId: id,
      role: "challenger",
      harness,
      taskInstructions: task,
      sandbox,
      signal: controller.signal,
      livePreviewUrl: process.env.HARNESS_LAB_PREVIEW_URL ?? sandbox.previewUrl,
      memoryNamespace: id,
      onEvent: ({kind, title}) => console.log(`[${kind}] ${title}`),
    });
    if (!controller.signal.aborted) await sandbox.exportWorkspaceTo(output);
    console.log(JSON.stringify({ result, output, benchmarkGrade: "not evaluated" }, null, 2));
    if (result.stoppedReason !== "completed") process.exitCode = 1;
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
    await sandbox?.destroy();
    await fs.rm(staging, { recursive: true, force: true });
  }
}
