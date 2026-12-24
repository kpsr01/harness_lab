import { exec as execCb } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  buildSanitizedSandboxEnv,
  type ExecResult,
  type FileDiffSummary,
  type SandboxCreateOptions,
  type SandboxSession,
} from "./sandbox";

const execAsync = promisify(execCb);
const MAX_OUTPUT_CHARS = 16_000;

async function copyDirRecursive(src: string, dest: string): Promise<void> {
  await fs.mkdir(dest, { recursive: true });
  const entries = await fs.readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(srcPath, destPath);
    } else if (entry.isFile()) {
      await fs.copyFile(srcPath, destPath);
    }
  }
}

async function listFilesRecursive(root: string, prefix = ""): Promise<string[]> {
  const results: string[] = [];
  const dir = prefix ? path.join(root, prefix) : root;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...(await listFilesRecursive(root, rel)));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results.sort();
}

function truncateOutput(text: string): string {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n...[truncated ${text.length - MAX_OUTPUT_CHARS} chars]`;
}

export class LocalIsolatedSandbox implements SandboxSession {
  readonly id: string;
  readonly backend = "local-isolated" as const;
  readonly workspaceRoot: string;
  private readonly baselineSnapshotDir: string;
  private readonly rootTempDir: string;
  private destroyed = false;

  private constructor(
    id: string,
    rootTempDir: string,
    workspaceRoot: string,
    baselineSnapshotDir: string,
  ) {
    this.id = id;
    this.rootTempDir = rootTempDir;
    this.workspaceRoot = workspaceRoot;
    this.baselineSnapshotDir = baselineSnapshotDir;
  }

  static async create(options: SandboxCreateOptions): Promise<LocalIsolatedSandbox> {
    const suffix = crypto.randomBytes(4).toString("hex");
    const id = `local-${options.role}-${suffix}`;
    const rootTempDir = await fs.mkdtemp(
      path.join(os.tmpdir(), `harness-lab-${options.role}-`),
    );
    const workspaceRoot = path.join(rootTempDir, "workspace");
    const baselineSnapshotDir = path.join(rootTempDir, "baseline");

    await copyDirRecursive(options.sourceWorkspaceDir, workspaceRoot);
    await copyDirRecursive(options.sourceWorkspaceDir, baselineSnapshotDir);

    return new LocalIsolatedSandbox(id, rootTempDir, workspaceRoot, baselineSnapshotDir);
  }

  private resolveSafePath(relativePath: string): string {
    const cleaned = relativePath.replace(/^\/+/, "");
    const resolved = path.resolve(this.workspaceRoot, cleaned);
    const rootWithSep = this.workspaceRoot.endsWith(path.sep)
      ? this.workspaceRoot
      : `${this.workspaceRoot}${path.sep}`;
    if (resolved !== this.workspaceRoot && !resolved.startsWith(rootWithSep)) {
      throw new Error(`Path escapes isolated sandbox: ${relativePath}`);
    }
    return resolved;
  }

  async readFile(relativePath: string): Promise<string> {
    const target = this.resolveSafePath(relativePath);
    return await fs.readFile(target, "utf8");
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    const target = this.resolveSafePath(relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, "utf8");
  }

  async editFile(
    relativePath: string,
    oldText: string,
    newText: string,
  ): Promise<{ replacements: number }> {
    const target = this.resolveSafePath(relativePath);
    const current = await fs.readFile(target, "utf8");
    if (!current.includes(oldText)) {
      throw new Error(`Target snippet not found in ${relativePath}`);
    }
    const updated = current.replace(oldText, newText);
    await fs.writeFile(target, updated, "utf8");
    return { replacements: 1 };
  }

  async exec(command: string, timeoutMs = 25_000): Promise<ExecResult> {
    const started = Date.now();
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: this.workspaceRoot,
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: buildSanitizedSandboxEnv() as NodeJS.ProcessEnv,
        shell: "/bin/bash",
      });
      return {
        exitCode: 0,
        stdout: truncateOutput(stdout),
        stderr: truncateOutput(stderr),
        timedOut: false,
        durationMs: Date.now() - started,
      };
    } catch (err: unknown) {
      const e = err as {
        code?: number | string;
        killed?: boolean;
        stdout?: string;
        stderr?: string;
        message?: string;
      };
      return {
        exitCode: typeof e.code === "number" ? e.code : 1,
        stdout: truncateOutput(e.stdout ?? ""),
        stderr: truncateOutput(e.stderr ?? e.message ?? "Command failed"),
        timedOut: Boolean(e.killed),
        durationMs: Date.now() - started,
      };
    }
  }

  async listFiles(): Promise<string[]> {
    return await listFilesRecursive(this.workspaceRoot);
  }

  async getDiffSummary(): Promise<FileDiffSummary> {
    const currentFiles = await listFilesRecursive(this.workspaceRoot);
    const baseFiles = await listFilesRecursive(this.baselineSnapshotDir);
    const allFiles = Array.from(new Set([...baseFiles, ...currentFiles])).sort();
    const changedFiles: string[] = [];
    const diffChunks: string[] = [];

    for (const rel of allFiles) {
      const basePath = path.join(this.baselineSnapshotDir, rel);
      const currPath = path.join(this.workspaceRoot, rel);
      const baseContent = await fs.readFile(basePath, "utf8").catch(() => null);
      const currContent = await fs.readFile(currPath, "utf8").catch(() => null);
      if (baseContent !== currContent) {
        changedFiles.push(rel);
        const beforeLines = (baseContent ?? "").split("\n").length;
        const afterLines = (currContent ?? "").split("\n").length;
        diffChunks.push(
          `--- a/${rel}\n+++ b/${rel}\n@@ lines: ${beforeLines} -> ${afterLines} @@`,
        );
      }
    }

    return {
      changedFiles,
      unifiedDiff: diffChunks.join("\n\n").slice(0, 8000),
    };
  }

  async exportWorkspaceTo(targetDir: string): Promise<void> {
    await copyDirRecursive(this.workspaceRoot, targetDir);
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    await fs.rm(this.rootTempDir, { recursive: true, force: true });
  }
}
