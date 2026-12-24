import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { SandboxSession } from "@/lib/partners/sandbox";
import type { EvaluationResult, TaskManifest } from "@/lib/types/harness";

const execFileAsync = promisify(execFile);

/**
 * Independent hidden evaluator.
 * Exports the agent's modified workspace to a fresh host temp directory and runs
 * the hidden grader script OUTSIDE the agent's sandbox so agents never see grader answers.
 */
export async function runIndependentGrader(
  task: TaskManifest,
  sandbox: SandboxSession,
): Promise<EvaluationResult> {
  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), "harness-grade-"));
  try {
    await sandbox.exportWorkspaceTo(stagingDir);
    const graderScript = path.join(task.graderDir, "grade.mjs");
    const { stdout } = await execFileAsync(process.execPath, [graderScript, stagingDir], {
      timeout: 20_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout.trim()) as EvaluationResult;
    return parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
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
    await fs.rm(stagingDir, { recursive: true, force: true });
  }
}
