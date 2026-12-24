import { Daytona, type Sandbox } from "@daytonaio/sdk";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  ExecResult,
  FileDiffSummary,
  SandboxCreateOptions,
  SandboxSession,
} from "./sandbox";

const REMOTE_WORKSPACE = "/workspace";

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
  readonly workspaceRoot = REMOTE_WORKSPACE;
  readonly previewUrl?: string;

  private readonly daytona: Daytona;
  private readonly sandbox: Sandbox;
  private readonly baselineContents: Map<string, string>;
  private destroyed = false;

  private constructor(
    daytona: Daytona,
    sandbox: Sandbox,
    baselineContents: Map<string, string>,
    previewUrl?: string,
  ) {
    this.daytona = daytona;
    this.sandbox = sandbox;
    this.id = sandbox.id;
    this.baselineContents = baselineContents;
    this.previewUrl = previewUrl;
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

    await sandbox.process.executeCommand(`mkdir -p ${REMOTE_WORKSPACE}`);

    const files = await collectLocalFiles(options.sourceWorkspaceDir);
    const baselineContents = new Map<string, string>();
    for (const file of files) {
      const remotePath = `${REMOTE_WORKSPACE}/${file.rel}`;
      const remoteDir = path.posix.dirname(remotePath);
      await sandbox.process.executeCommand(`mkdir -p "${remoteDir}"`);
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

    return new DaytonaSandboxSession(daytona, sandbox, baselineContents, previewUrl);
  }

  private remotePath(relativePath: string): string {
    const cleaned = relativePath.replace(/^\/+/, "");
    const normalized = path.posix.normalize(`${REMOTE_WORKSPACE}/${cleaned}`);
    if (
      normalized !== REMOTE_WORKSPACE &&
      !normalized.startsWith(`${REMOTE_WORKSPACE}/`)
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
    await this.sandbox.process.executeCommand(`mkdir -p "${dir}"`);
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
    const res = await this.sandbox.process.executeCommand(
      command,
      REMOTE_WORKSPACE,
      undefined,
      Math.max(5, Math.ceil(timeoutMs / 1000)),
    );
    return {
      exitCode: res.exitCode,
      stdout: res.result ?? "",
      stderr: "",
      timedOut: false,
      durationMs: Date.now() - started,
    };
  }

  async listFiles(): Promise<string[]> {
    const res = await this.sandbox.process.executeCommand(
      `find ${REMOTE_WORKSPACE} -maxdepth 5 -type f ! -path '*/node_modules/*' ! -path '*/.git/*' | sed 's|^${REMOTE_WORKSPACE}/||' | sort`,
    );
    return (res.result ?? "")
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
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
        diffs.push(`--- a/${rel}\n+++ b/${rel}`);
      }
    }
    return { changedFiles, unifiedDiff: diffs.join("\n\n") };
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
