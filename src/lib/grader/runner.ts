import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { DaytonaSandboxSession } from "@/lib/partners/daytona";
import { InstaboxSandboxSession } from "@/lib/partners/instabox";
import { buildSanitizedSandboxEnv, type SandboxSession } from "@/lib/partners/sandbox";
import type { EvaluationResult, TaskManifest } from "@/lib/types/harness";

const execFileAsync = promisify(execFile);
const MAX_FILES = 256;
const MAX_FILE_BYTES = 256 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const BROWSER_TASKS = new Set(["react-kanban-bugfix", "responsive-incident-dashboard", "checkout-release-audit", "frontend-forge-build", "clinic-accessibility-repair"]);

function safeRelative(rel: string): boolean {
  return rel.length > 0 && rel.length <= 512 && !rel.startsWith("/") &&
    !/[\\:\u0000-\u001f]/.test(rel) &&
    rel.split("/").every((part) => part !== "." && part !== ".." && part.length > 0 &&
      !/^(?:node_modules|\.git|\.env(?:\..*)?)$/i.test(part));
}

function shellArg(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

async function copyCandidate(sandbox: SandboxSession, destination: string): Promise<void> {
  const list = await sandbox.listFiles();
  if (list.length > MAX_FILES) throw new Error("Workspace exceeds grader file count limit.");
  let total = 0;
  for (const rel of list) {
    if (!safeRelative(rel)) continue;
    const body = await sandbox.readFile(rel);
    const size = Buffer.byteLength(body, "utf8");
    if (size > MAX_FILE_BYTES || (total += size) > MAX_TOTAL_BYTES) throw new Error("Workspace exceeds grader file size limits.");
    const target = path.resolve(destination, rel);
    if (!target.startsWith(destination + path.sep)) throw new Error("Unsafe grader export path.");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body, { encoding: "utf8", flag: "wx" });
  }
}

function assertEvaluation(value: unknown, task: TaskManifest): EvaluationResult {
  if (!value || typeof value !== "object") throw new Error("Invalid grader result.");
  const ev = value as EvaluationResult;
  if (typeof ev.passed !== "boolean" || typeof ev.score !== "number" || !Number.isFinite(ev.score) ||
      ev.score < 0 || ev.score > 1 ||
      !Number.isInteger(ev.totalChecks) || ev.totalChecks < 1 || ev.totalChecks > 100 ||
      !Number.isInteger(ev.passedChecks) || ev.passedChecks < 0 || ev.passedChecks > ev.totalChecks ||
      ev.evaluatorVersion !== task.evaluatorVersion || !Array.isArray(ev.checks) || ev.checks.length !== ev.totalChecks ||
      ev.checks.some(c => !c || typeof c.passed !== "boolean" || typeof c.id !== "string" || typeof c.name !== "string" ||
        !["functional", "ui", "regression", "security"].includes(c.category) || typeof c.detail !== "string" || !Number.isFinite(c.durationMs)) ||
      ev.checks.filter(c => c.passed).length !== ev.passedChecks || ev.passed !== (ev.totalChecks === ev.passedChecks) ||
      Math.abs(ev.score - ev.passedChecks / ev.totalChecks) > 0.011 || typeof ev.summary !== "string") {
    throw new Error("Independent evaluator returned an inconsistent result.");
  }
  return {
    ...ev,
    summary: ev.summary.slice(0, 300),
    checks: ev.checks.map(c => ({ ...c, name: c.name.slice(0, 200), detail: c.detail.slice(0, 500) })),
  };
}

function parseOutput(stdout: string, task: TaskManifest): EvaluationResult {
  // SDK process streams can contain extra informational lines from Chromium.
  // Parse a complete structured report and reject inconsistent/missing fields.
  const lines = stdout.trim().split("\n");
  const finalLine = lines[lines.length - 1] ?? "";
  return assertEvaluation(JSON.parse(finalLine), task);
}

/**
 * Graders are not mounted in either coding lane. After a lane has stopped we
 * copy bounded regular content into a fresh, credential-free grading VM,
 * upload the trusted grader separately, run verification there and destroy it.
 * Never import candidate code in the credential-bearing production worker.
 * Local subprocess mode is reserved for explicitly trusted development/tests.
 */
export async function runIndependentGrader(
  task: TaskManifest,
  sandbox: SandboxSession,
  options: { signal?: AbortSignal } = {},
): Promise<EvaluationResult> {
  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-grade-"));
  const candidateDir = path.join(stagingDir, "candidate");
  const graderDir = path.join(stagingDir, "grader");
  let gradeSandbox: SandboxSession | undefined;
  try {
    if (options.signal?.aborted) throw new Error("Grading cancelled.");
    await fs.mkdir(candidateDir);
    await copyCandidate(sandbox, candidateDir);
    await fs.cp(task.graderDir, graderDir, { recursive: true, dereference: false, errorOnExist: true });
    const browserRequired = BROWSER_TASKS.has(task.slug);
    if (sandbox.backend === "local-isolated") {
      // Unit tests and trusted offline development only. This is NOT a sandbox.
      if (process.env.NODE_ENV === "production" || (process.env.NODE_ENV !== "test" && process.env.HARNESS_LAB_ALLOW_LOCAL !== "1")) {
        throw new Error("Local grading disabled.");
      }
      const env = buildSanitizedSandboxEnv() as NodeJS.ProcessEnv;
      if (process.env.HARNESS_LAB_CHROMIUM_PATH) env.HARNESS_LAB_CHROMIUM_PATH = process.env.HARNESS_LAB_CHROMIUM_PATH;
      const localPlaywright = path.join(process.cwd(), "node_modules", "playwright");
      if (browserRequired) {
        // Trusted dependency only, not the candidate's modules or package hooks.
        await fs.mkdir(path.join(graderDir, "node_modules"), { recursive: true });
        await fs.symlink(localPlaywright, path.join(graderDir, "node_modules", "playwright"));
      }
      const { stdout } = await execFileAsync(process.execPath, [path.join(graderDir, "grade.mjs"), candidateDir], {
        timeout: 60_000,
        maxBuffer: 2 * 1024 * 1024,
        env,
        signal: options.signal,
      });
      return parseOutput(stdout, task);
    }

    const createOptions = {
      experimentId: "grade-" + randomUUID(),
      role: "baseline" as const,
      sourceWorkspaceDir: stagingDir,
      grading: true,
      // Browser dependencies may be fetched only inside the credential-free VM.
      // Use a provisioned browser snapshot to avoid installation on every run.
      blockOutbound: !browserRequired || (sandbox.backend === "daytona" && Boolean(process.env.HARNESS_LAB_DAYTONA_GRADER_SNAPSHOT)),
    };
    gradeSandbox = sandbox.backend === "daytona"
      ? await DaytonaSandboxSession.create(createOptions)
      : await InstaboxSandboxSession.create(createOptions);
    if (options.signal?.aborted) throw new Error("Grading cancelled.");
    if (browserRequired) {
      const root = shellArg(path.posix.join(gradeSandbox.workspaceRoot, "grader"));
      const preinstalled = sandbox.backend === "daytona" && Boolean(process.env.HARNESS_LAB_DAYTONA_GRADER_SNAPSHOT);
      const setup = await gradeSandbox.exec(
        preinstalled
          ? `test -f /opt/harness-grader/node_modules/playwright/package.json && ln -s /opt/harness-grader/node_modules ${root}/node_modules`
          : `npm --no-audit --no-fund install --prefix ${root} --no-save --no-package-lock --ignore-scripts playwright@1.66.1 && ${root}/node_modules/.bin/playwright install chromium`,
        preinstalled ? 5_000 : 55_000,
      );
      if (setup.exitCode !== 0) throw new Error("Playwright browser setup failed in grading sandbox.");
    }
    if (options.signal?.aborted) throw new Error("Grading cancelled.");
    const gradePath = shellArg(path.posix.join(gradeSandbox.workspaceRoot, "grader", "grade.mjs"));
    const candidatePath = shellArg(path.posix.join(gradeSandbox.workspaceRoot, "candidate"));
    const result = await gradeSandbox.exec(`node ${gradePath} ${candidatePath}`, 35_000);
    if (result.exitCode !== 0) throw new Error("Independent evaluator failed inside its isolated VM.");
    return parseOutput(result.stdout, task);
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "Independent grading failed.";
    return {
      passed: false,
      score: 0,
      totalChecks: 1,
      passedChecks: 0,
      evaluatorVersion: task.evaluatorVersion,
      summary: `Grader failed to execute: ${message}`,
      checks: [
        {
          id: "grader-error",
          name: "Independent grader execution",
          category: "functional",
          passed: false,
          durationMs: 0,
          detail: message,
        },
      ],
    };
  } finally {
    await gradeSandbox?.destroy().catch(() => {});
    await fs.rm(stagingDir, { recursive: true, force: true });
  }
}
