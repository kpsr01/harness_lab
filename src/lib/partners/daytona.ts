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

async function collectLocalFiles(
  root: string,
  prefix = "",
): Promise<Array<{ rel: string; content: Buffer }>> {
  const out: Array<{ rel: string; content: Buffer }> = [];
  const dir = prefix ? path.join(root, prefix) : root;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(root, rel);
    if (entry.isDirectory()) {
      out.push(...(await collectLocalFiles(root, rel)));
    } else if (entry.isFile()) {
      out.push({ rel, content: await fs.readFile(full) });
    }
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

    const sandbox = await daytona.create({
      language: "typescript",
      labels: {
        app: "harness-lab",
        experimentId: options.experimentId,
        role: options.role,
      },
      autoStopInterval: 15,
    });

    const baseWorkDir = (await sandbox.getWorkDir().catch(() => undefined)) || "/home/daytona";
    const workspaceRoot = path.posix.join(baseWorkDir, "harness-workspace");
    await DaytonaSandboxSession.ensureRemoteDir(sandbox, workspaceRoot);

    const files = await collectLocalFiles(options.sourceWorkspaceDir);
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
  }

  private remotePath(relativePath: string): string {
    const cleaned = relativePath.replace(/^\/+/, "");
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
    const buf = await this.sandbox.fs.downloadFile(this.remotePath(relativePath));
    return buf.toString("utf8");
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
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
      if (entry.isDir) continue;
      const fullPath =
        (entry as { path?: string }).path ??
        path.posix.join(this.workspaceRoot, entry.name);
      const rel = fullPath.startsWith(prefix)
        ? fullPath.slice(prefix.length)
        : entry.name;
      if (
        !rel ||
        rel.startsWith("node_modules/") ||
        rel.includes("/node_modules/") ||
        rel.startsWith(".git/") ||
        rel.includes("/.git/")
      ) {
        continue;
      }
      files.push(rel);
    }

    return Array.from(new Set(files)).sort();
  }

  async getDiffSummary(): Promise<FileDiffSummary> {
    const files = await this.listFiles();
    const changedFiles: string[] = [];
    const diffs: string[] = [];
    for (const rel of files) {
      const current = await this.readFile(rel).catch(() => "");
      const base = this.baselineContents.get(rel);
      if (base !== current) {
        changedFiles.push(rel);
        diffs.push(buildUnifiedDiff(rel, base ?? "", current));
      }
    }
    return { changedFiles, unifiedDiff: diffs.join("\n\n").slice(0, 14_000) };
  }

  async exportWorkspaceTo(targetDir: string): Promise<void> {
    const files = await this.listFiles();
    for (const rel of files) {
      const content = await this.readFile(rel);
      const localPath = path.join(targetDir, rel);
      await fs.mkdir(path.dirname(localPath), { recursive: true });
      await fs.writeFile(localPath, content, "utf8");
    }
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    await this.daytona.delete(this.sandbox).catch(() => {});
  }
}
