import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { buildUnifiedDiff } from "@/lib/diff/unified-diff";
import type {
  ExecResult,
  FileDiffSummary,
  SandboxCreateOptions,
  SandboxSession,
} from "./sandbox";

const INSTABOX_API_BASE = "https://api.instabox.sh/v1";
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_WORKSPACE_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 300;
const EXCLUDED = new Set(["node_modules", ".git", ".env", ".env.local"]);
type RemoteEntry = { name: string; type: "file" | "dir" | "symlink" | "other"; size: number };
type RemoteListing = { path: string; type: string; size: number; entries?: RemoteEntry[]; truncated?: boolean };
type Operation = { id: string; machineId: string; state: string };

export function isInstaboxConfigured(): boolean {
  return Boolean(process.env.INSTABOX_API_KEY?.trim());
}

function safeRelativePath(relativePath: string): string {
  const normalized = path.posix.normalize(relativePath);
  if (!relativePath || path.posix.isAbsolute(relativePath) || normalized === "." ||
      normalized === ".." || normalized.startsWith("../") || /[\\\0]/.test(relativePath)) {
    throw new Error("Path outside InstaBox workspace.");
  }
  return normalized;
}

async function collectFiles(root: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  let total = 0;
  async function visit(relative: string, depth: number): Promise<void> {
    if (depth > 16) throw new Error("InstaBox seed workspace is too deeply nested.");
    for (const entry of await fs.readdir(path.join(root, relative), { withFileTypes: true })) {
      if (EXCLUDED.has(entry.name) || entry.name.startsWith(".env.")) continue;
      const rel = safeRelativePath(path.posix.join(relative, entry.name));
      if (entry.isDirectory()) {
        await visit(rel, depth + 1);
      } else if (entry.isFile()) {
        const source = path.join(root, rel);
        const size = (await fs.stat(source)).size;
        total += size;
        if (size > MAX_FILE_BYTES || total > MAX_WORKSPACE_BYTES || files.size >= MAX_FILES) {
          throw new Error("InstaBox seed workspace exceeds file limits.");
        }
        files.set(rel, await fs.readFile(source, "utf8"));
      }
    }
  }
  await visit("", 0);
  return files;
}

/**
 * Alternative full VM backend using the documented InstaBox API.
 * https://instabox.sh/docs/api/machines.md
 * https://instabox.sh/docs/api/commands.md
 * https://api.instabox.sh/v1/openapi.json
 *
 * The old /boxes API was not part of the published OpenAPI specification.
 * Machines are asynchronous, and exec/files require runtime.ready.
 */
export class InstaboxSandboxSession implements SandboxSession {
  readonly backend = "instabox" as const;
  readonly workspaceRoot = "/data/home/harness-workspace";
  readonly previewUrl?: string;
  private destroyed = false;

  private constructor(
    readonly id: string,
    private readonly apiKey: string,
    private readonly baselineContents: Map<string, string>,
  ) {}

  private static async request(apiKey: string, endpoint: string, init: RequestInit,
    timeoutMs = 25_000): Promise<Response> {
    const response = await fetch(INSTABOX_API_BASE + endpoint, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      throw new Error(`InstaBox ${init.method ?? "GET"} request failed (HTTP ${response.status})`);
    }
    return response;
  }

  private request(endpoint: string, init: RequestInit, timeoutMs?: number): Promise<Response> {
    return InstaboxSandboxSession.request(this.apiKey, `/machines/${encodeURIComponent(this.id)}${endpoint}`, init, timeoutMs);
  }

  private remotePath(rel: string): string {
    return path.posix.join(this.workspaceRoot, safeRelativePath(rel));
  }

  static async create(options: SandboxCreateOptions): Promise<InstaboxSandboxSession> {
    const apiKey = process.env.INSTABOX_API_KEY?.trim();
    if (!apiKey) throw new Error("INSTABOX_API_KEY is not configured.");
    // Bound input before creating a billable machine.
    const files = await collectFiles(options.sourceWorkspaceDir);
    const creation = await this.request(apiKey, "/machines", {
      method: "POST",
      headers: { "Idempotency-Key": randomUUID() },
      body: JSON.stringify({
        name: `harness-lab-${options.role}-${randomUUID().slice(0, 8)}`,
        templateId: "agent-browser",
        deleteAfterSeconds: 600,
        vault: false,
        secrets: [],
        envSecrets: [],
        metadata: { app: "harness-lab", role: options.role },
        ...(options.blockOutbound ? { networkPolicy: { outbound: "restricted", allowDomains: [], allowCidrs: [] } } : {}),
      }),
    });
    const operation = (await creation.json()) as Operation;
    if (typeof operation.machineId !== "string" || !operation.machineId) {
      throw new Error("InstaBox creation did not return a machine ID.");
    }
    const session = new InstaboxSandboxSession(operation.machineId, apiKey, files);
    try {
      const deadline = Date.now() + 75_000;
      let ready = false;
      while (Date.now() < deadline) {
        const current = await session.request("", { method: "GET" });
        const machine = (await current.json()) as { state: string; runtime: { ready?: boolean } };
        if (machine.state === "running" && machine.runtime?.ready === true) {
          ready = true;
          break;
        }
        if (["error", "deleted", "deleting"].includes(machine.state)) {
          throw new Error(`InstaBox provisioning terminated in state ${machine.state}.`);
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      if (!ready) throw new Error("InstaBox did not become ready within 75 seconds.");
      const mkdir = await session.execFromHome("mkdir -p /data/home/harness-workspace", 10_000);
      if (mkdir.exitCode !== 0) throw new Error("Could not create InstaBox workspace.");
      for (const [rel, content] of files) await session.writeFile(rel, content);
      return session;
    } catch (error) {
      await session.destroy().catch(() => {});
      throw error;
    }
  }

  async readFile(relativePath: string): Promise<string> {
    const remotePath = this.remotePath(relativePath);
    const metadata = await this.request(`/files?path=${encodeURIComponent(remotePath)}`, { method: "GET" });
    const stat = (await metadata.json()) as RemoteListing;
    if (stat.path !== remotePath || stat.type !== "file" || stat.size > MAX_FILE_BYTES) {
      throw new Error("InstaBox file is not a bounded regular workspace file.");
    }
    const response = await this.request(`/files/content?path=${encodeURIComponent(remotePath)}`, {
      method: "GET",
      headers: { Range: `bytes=0-${MAX_FILE_BYTES}` },
    });
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("InstaBox file exceeds read limit.");
    return Buffer.from(bytes).toString("utf8");
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new Error("InstaBox file exceeds write limit.");
    await this.request(`/files?path=${encodeURIComponent(this.remotePath(relativePath))}&parents=true`, {
      method: "PUT",
      headers: { "Content-Type": "application/octet-stream" },
      body: content,
    });
  }

  async editFile(relativePath: string, oldText: string, newText: string): Promise<{ replacements: number }> {
    const current = await this.readFile(relativePath);
    if (!current.includes(oldText)) throw new Error("Target snippet not found.");
    await this.writeFile(relativePath, current.replace(oldText, newText));
    return { replacements: 1 };
  }

  private async execute(command: string, cwd: string, timeoutMs: number): Promise<ExecResult> {
    const started = Date.now();
    const response = await this.request("/exec", {
      method: "POST",
      body: JSON.stringify({
        cmd: command,
        cwd,
        timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)),
        envs: {},
      }),
    }, timeoutMs + 5000);
    const result = (await response.json()) as {
      exitCode: number; stdout: string; stderr: string; timedOut: boolean;
    };
    return {
      exitCode: result.exitCode,
      stdout: result.stdout.slice(0, 16_000),
      stderr: result.stderr.slice(0, 16_000),
      timedOut: result.timedOut,
      durationMs: Date.now() - started,
    };
  }

  private execFromHome(command: string, timeoutMs: number): Promise<ExecResult> {
    return this.execute(command, "/data/home", timeoutMs);
  }

  exec(command: string, timeoutMs = 30_000): Promise<ExecResult> {
    return this.execute(command, this.workspaceRoot, timeoutMs);
  }

  async listFiles(): Promise<string[]> {
    const files: string[] = [];
    async function visit(self: InstaboxSandboxSession, directory: string, depth: number): Promise<void> {
      if (depth > 16) throw new Error("InstaBox workspace exceeds depth limit.");
      const remoteDir = directory ? self.remotePath(directory) : self.workspaceRoot;
      const response = await self.request(`/files?path=${encodeURIComponent(remoteDir)}`, { method: "GET" });
      const data = (await response.json()) as RemoteListing;
      if (data.path !== remoteDir || data.type !== "dir" || data.truncated) {
        throw new Error("InstaBox workspace listing was incomplete or unsafe.");
      }
      for (const item of data.entries ?? []) {
        if (EXCLUDED.has(item.name) || item.name.startsWith(".env.")) continue;
        if (item.name.includes("/") || item.name === "." || item.name === "..") throw new Error("Invalid file name returned by InstaBox.");
        const rel = safeRelativePath(path.posix.join(directory, item.name));
        if (item.type === "dir") await visit(self, rel, depth + 1);
        if (item.type === "file" && item.size <= MAX_FILE_BYTES) {
          if (files.length >= MAX_FILES) throw new Error("InstaBox workspace file cap exceeded.");
          files.push(rel);
        }
      }
    }
    await visit(this, "", 0);
    return files.sort();
  }

  async getDiffSummary(): Promise<FileDiffSummary> {
    const files = new Set(await this.listFiles());
    const changedFiles: string[] = [];
    const diffs: string[] = [];
    let total = 0;
    for (const rel of new Set([...this.baselineContents.keys(), ...files])) {
      const before = this.baselineContents.get(rel);
      const after = files.has(rel) ? await this.readFile(rel) : undefined;
      total += Buffer.byteLength(after ?? "");
      if (total > MAX_WORKSPACE_BYTES) throw new Error("InstaBox diff exceeds workspace limit.");
      if (before !== after) {
        changedFiles.push(rel);
        if (diffs.join("").length < 14_000) diffs.push(buildUnifiedDiff(rel, before ?? "", after ?? ""));
      }
    }
    return { changedFiles, unifiedDiff: diffs.join("\n").slice(0, 14_000) };
  }

  async exportWorkspaceTo(targetDir: string): Promise<void> {
    let total = 0;
    for (const rel of await this.listFiles()) {
      const content = await this.readFile(rel);
      total += Buffer.byteLength(content);
      if (total > MAX_WORKSPACE_BYTES) throw new Error("InstaBox export exceeds workspace limit.");
      const localPath = path.resolve(targetDir, safeRelativePath(rel));
      if (!localPath.startsWith(path.resolve(targetDir) + path.sep)) throw new Error("Export path escapes target.");
      await fs.mkdir(path.dirname(localPath), { recursive: true });
      await fs.writeFile(localPath, content, "utf8");
    }
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return;
    await this.request("", {
      method: "DELETE",
      headers: { "Idempotency-Key": randomUUID(), "X-Confirm-Delete": this.id },
    }, 15_000);
    this.destroyed = true;
  }
}
