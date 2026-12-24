import { Daytona, type Sandbox } from "@daytonaio/sdk";
import fs from "node:fs/promises";
import path from "node:path";
import { buildUnifiedDiff } from "@/lib/diff/unified-diff";
import type {
  ExecResult,
  FileDiffSummary,
  SandboxCreateOptions,
  SandboxSession,
} from "./sandbox";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_WORKSPACE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 300;

function safeRelativePath(input: string): string {
  const cleaned = path.posix.normalize(input);
  if (!input || path.posix.isAbsolute(input) || cleaned === "." || cleaned === ".." ||
      cleaned.startsWith("../") || /[\\\0]/.test(input)) {
    throw new Error("Invalid Daytona workspace path.");
  }
  return cleaned;
}

async function collectLocalFiles(
  root: string,
  prefix = "",
): Promise<Array<{ rel: string; content: Buffer }>> {
  const out: Array<{ rel: string; content: Buffer }> = [];
  const dir = prefix ? path.join(root, prefix) : root;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git" || /^\.env(?:\.|$)/.test(entry.name)) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(root, rel);
    if (entry.isDirectory()) {
      out.push(...(await collectLocalFiles(root, rel)));
    } else if (entry.isFile()) {
      const size = (await fs.stat(full)).size;
      if (size > MAX_FILE_BYTES) throw new Error("Daytona seed file exceeds size limit.");
      out.push({ rel, content: await fs.readFile(full) });
      if (out.length > MAX_FILES || out.reduce((total, file) => total + file.content.length, 0) > MAX_WORKSPACE_BYTES) {
        throw new Error("Daytona seed workspace exceeds file limits.");
      }
    }
  }
  if (out.length > MAX_FILES || out.reduce((total, file) => total + file.content.length, 0) > MAX_WORKSPACE_BYTES) {
    throw new Error("Daytona seed workspace exceeds file limits.");
  }
  return out;
}

export function isDaytonaConfigured(): boolean {
  return Boolean(process.env.DAYTONA_API_KEY?.trim());
}

export class DaytonaSandboxSession implements SandboxSession {
  readonly id: string;
  readonly backend = "daytona" as const;
  readonly workspaceRoot: string;
  readonly previewUrl?: string;

  private readonly daytona: Daytona;
  private readonly sandbox: Sandbox;
  private readonly baselineContents: Map<string, string>;
  private destroyed = false;

  private constructor(
    daytona: Daytona,
    sandbox: Sandbox,
    workspaceRoot: string,
    baselineContents: Map<string, string>,
    previewUrl?: string,
  ) {
    this.daytona = daytona;
    this.sandbox = sandbox;
    this.id = sandbox.id;
    this.workspaceRoot = workspaceRoot;
    this.baselineContents = baselineContents;
    this.previewUrl = previewUrl;
  }

  private static async ensureRemoteDir(
    sandbox: Sandbox,
    dirPath: string,
  ): Promise<void> {
    const parts = dirPath.split("/").filter(Boolean);
    let curr = "";
    for (const part of parts) {
      curr += `/${part}`;
      await sandbox.fs.createFolder(curr, "755").catch(() => {});
    }
  }

  static async create(options: SandboxCreateOptions): Promise<DaytonaSandboxSession> {
    const apiKey = process.env.DAYTONA_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        "DAYTONA_API_KEY is not configured. Set DAYTONA_API_KEY to use Daytona sandboxes.",
      );
    }

    const daytona = new Daytona({
      apiKey,
      ...(process.env.DAYTONA_API_URL ? { apiUrl: process.env.DAYTONA_API_URL } : {}),
      ...(process.env.DAYTONA_TARGET ? { target: process.env.DAYTONA_TARGET } : {}),
    });

    // Validate bounded input before allocating a remote sandbox.
    const files = await collectLocalFiles(options.sourceWorkspaceDir);
    const sandbox = await daytona.create({
      language: "typescript",
      ...(options.grading && process.env.HARNESS_LAB_DAYTONA_GRADER_SNAPSHOT?.trim()
        ? { snapshot: process.env.HARNESS_LAB_DAYTONA_GRADER_SNAPSHOT.trim() }
        : {}),
      labels: {
        app: "harness-lab",
        experimentId: options.experimentId,
        role: options.role,
      },
      autoStopInterval: 5,
      autoDeleteInterval: 0,
      ttlMinutes: 10,
      public: false,
      envVars: {},
      ...(options.blockOutbound ? { networkBlockAll: true } : {}),
    });

    try {
    const baseWorkDir = (await sandbox.getWorkDir().catch(() => undefined)) || "/home/daytona";
    const workspaceRoot = path.posix.join(baseWorkDir, "harness-workspace");
    await DaytonaSandboxSession.ensureRemoteDir(sandbox, workspaceRoot);

    const baselineContents = new Map<string, string>();
    const createdDirs = new Set<string>([workspaceRoot]);

    for (const file of files) {
      const remotePath = path.posix.join(workspaceRoot, file.rel);
      const remoteDir = path.posix.dirname(remotePath);
      if (!createdDirs.has(remoteDir)) {
        await DaytonaSandboxSession.ensureRemoteDir(sandbox, remoteDir);
        createdDirs.add(remoteDir);
      }
      await sandbox.fs.uploadFile(file.content, remotePath);
      baselineContents.set(file.rel, file.content.toString("utf8"));
    }

    let previewUrl: string | undefined;
    if (options.previewPort) {
      try {
        const preview = await sandbox.getPreviewLink(options.previewPort);
        previewUrl = preview.url;
      } catch {
        // Preview link is optional when no dev server is listening yet
      }
    }

    return new DaytonaSandboxSession(
      daytona,
      sandbox,
      workspaceRoot,
      baselineContents,
      previewUrl,
    );
    } catch (err) {
      await daytona.delete(sandbox).catch(() => {});
      throw err;
    }
  }

  private remotePath(relativePath: string): string {
    const cleaned = safeRelativePath(relativePath);
    const normalized = path.posix.normalize(`${this.workspaceRoot}/${cleaned}`);
    if (
      normalized !== this.workspaceRoot &&
      !normalized.startsWith(`${this.workspaceRoot}/`)
    ) {
      throw new Error(`Path escapes Daytona workspace: ${relativePath}`);
    }
    return normalized;
  }

  async readFile(relativePath: string): Promise<string> {
    const remote = this.remotePath(relativePath);
    const info = await this.sandbox.fs.getFileDetails(remote);
    if (info.isDir || info.size > MAX_FILE_BYTES) throw new Error("Daytona file exceeds read limit.");
    const stream = await this.sandbox.fs.downloadFileStream(remote, 20);
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of stream) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > MAX_FILE_BYTES) {
          throw new Error("Daytona file exceeds read limit.");
        }
        chunks.push(bytes);
      }
    } finally {
      stream.destroy();
    }
    return Buffer.concat(chunks).toString("utf8");
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error("Daytona file exceeds write limit.");
    const target = this.remotePath(relativePath);
    const dir = path.posix.dirname(target);
    if (dir !== this.workspaceRoot) {
      await DaytonaSandboxSession.ensureRemoteDir(this.sandbox, dir);
    }
    await this.sandbox.fs.uploadFile(Buffer.from(content, "utf8"), target);
  }

  async editFile(
    relativePath: string,
    oldText: string,
    newText: string,
  ): Promise<{ replacements: number }> {
    const current = await this.readFile(relativePath);
    if (!current.includes(oldText)) {
      throw new Error(`Target snippet not found in ${relativePath}`);
    }
    await this.writeFile(relativePath, current.replace(oldText, newText));
    return { replacements: 1 };
  }

  async exec(command: string, timeoutMs = 30_000): Promise<ExecResult> {
    const started = Date.now();
    const timeoutSec = Math.max(5, Math.ceil(timeoutMs / 1000));
    const res = await this.sandbox.process.executeCommand(
      command,
      this.workspaceRoot,
      { SHELL: "/bin/sh" },
      timeoutSec,
    );

    // Some Daytona images have /etc/passwd shell set to /usr/bin/zsh which may not exist.
    // Fall back to executing via Node's child_process.spawnSync("/bin/sh", ...) through codeRun.
    if (
      res.exitCode !== 0 &&
      typeof res.result === "string" &&
      /fork\/exec .*zsh: no such file or directory/i.test(res.result)
    ) {
      const runnerCode = `
const { spawnSync } = require("node:child_process");
const r = spawnSync("/bin/sh", ["-c", ${JSON.stringify(command)}], {
  cwd: ${JSON.stringify(this.workspaceRoot)},
  encoding: "utf8",
  timeout: ${timeoutMs},
});
console.log(JSON.stringify({
  exitCode: typeof r.status === "number" ? r.status : 1,
  stdout: r.stdout || "",
  stderr: r.stderr || (r.error ? r.error.message : ""),
  timedOut: Boolean(r.signal === "SIGTERM"),
}));
`;
      const codeRes = await this.sandbox.process.codeRun(
        runnerCode,
        undefined,
        timeoutSec,
      );
      try {
        const lines = (codeRes.result ?? "").trim().split("\n");
        const parsed = JSON.parse(lines[lines.length - 1] ?? "{}") as {
          exitCode?: number;
          stdout?: string;
          stderr?: string;
          timedOut?: boolean;
        };
        return {
          exitCode: parsed.exitCode ?? codeRes.exitCode ?? 1,
          stdout: parsed.stdout ?? "",
          stderr: parsed.stderr ?? "",
          timedOut: Boolean(parsed.timedOut),
          durationMs: Date.now() - started,
        };
      } catch {
        return {
          exitCode: codeRes.exitCode ?? 1,
          stdout: codeRes.result ?? "",
          stderr: "",
          timedOut: false,
          durationMs: Date.now() - started,
        };
      }
    }

    return {
      exitCode: res.exitCode,
      stdout: res.result ?? "",
      stderr: "",
      timedOut: false,
      durationMs: Date.now() - started,
    };
  }

  async listFiles(): Promise<string[]> {
    const entries = await this.sandbox.fs.listFiles(this.workspaceRoot, {
      depth: 5,
    });
    const prefix = this.workspaceRoot.endsWith("/")
      ? this.workspaceRoot
      : `${this.workspaceRoot}/`;
    const files: string[] = [];

    for (const entry of entries) {
      if (entry.isDir || entry.size > MAX_FILE_BYTES) continue;
      const fullPath =
        (entry as { path?: string }).path ??
        path.posix.join(this.workspaceRoot, entry.name);
      const rel = fullPath.startsWith(prefix)
        ? fullPath.slice(prefix.length)
        : entry.name;
      if (
        !rel ||
        /(^|\/)\.env(?:\.|$)/.test(rel) ||
        rel.startsWith("node_modules/") ||
        rel.includes("/node_modules/") ||
        rel.startsWith(".git/") ||
        rel.includes("/.git/")
      ) {
        continue;
      }
      if (files.length >= MAX_FILES) throw new Error("Daytona workspace file cap exceeded.");
      files.push(safeRelativePath(rel));
    }

    return Array.from(new Set(files)).sort();
  }

  async getDiffSummary(): Promise<FileDiffSummary> {
    const files = await this.listFiles();
    const changedFiles: string[] = [];
    const diffs: string[] = [];
    const currentFiles = new Set(files);
    let total = 0;
    for (const rel of new Set([...this.baselineContents.keys(), ...files])) {
      const current = currentFiles.has(rel) ? await this.readFile(rel) : undefined;
      total += Buffer.byteLength(current ?? "");
      if (total > MAX_WORKSPACE_BYTES) throw new Error("Daytona diff exceeds workspace limit.");
      const base = this.baselineContents.get(rel);
      if (base !== current) {
        changedFiles.push(rel);
        diffs.push(buildUnifiedDiff(rel, base ?? "", current ?? ""));
      }
    }
    return { changedFiles, unifiedDiff: diffs.join("\n\n").slice(0, 14_000) };
  }

  async exportWorkspaceTo(targetDir: string): Promise<void> {
    const files = await this.listFiles();
    let total = 0;
    for (const rel of files) {
      const content = await this.readFile(rel);
      total += Buffer.byteLength(content);
      if (total > MAX_WORKSPACE_BYTES) throw new Error("Daytona export exceeds workspace limit.");
      const localPath = path.resolve(targetDir, safeRelativePath(rel));
      if (!localPath.startsWith(path.resolve(targetDir) + path.sep)) throw new Error("Export path escapes target.");
      await fs.mkdir(path.dirname(localPath), { recursive: true });
      await fs.writeFile(localPath, content, "utf8");
    }
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    await this.daytona.delete(this.sandbox);
    this.destroyed = true;
  }
}
