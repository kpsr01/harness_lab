import fs from "node:fs/promises";
import path from "node:path";
import type {
  ExecResult,
  FileDiffSummary,
  SandboxCreateOptions,
  SandboxSession,
} from "./sandbox";

const INSTABOX_API_BASE = "https://api.instabox.sh/v1";

export function isInstaboxConfigured(): boolean {
  return Boolean(process.env.INSTABOX_API_KEY?.trim());
}

/**
 * Alternative VM backend adapter for Instabox (`api.instabox.sh`).
 * Used to compare sandbox infrastructure separately from harness changes.
 */
export class InstaboxSandboxSession implements SandboxSession {
  readonly id: string;
  readonly backend = "instabox" as const;
  readonly workspaceRoot = "/workspace";
  readonly previewUrl?: string;

  private readonly apiKey: string;
  private readonly baselineContents: Map<string, string>;
  private destroyed = false;

  private constructor(
    id: string,
    apiKey: string,
    baselineContents: Map<string, string>,
    previewUrl?: string,
  ) {
    this.id = id;
    this.apiKey = apiKey;
    this.baselineContents = baselineContents;
    this.previewUrl = previewUrl;
  }

  private async request<T>(endpoint: string, init: RequestInit): Promise<T> {
    const res = await fetch(`${INSTABOX_API_BASE}${endpoint}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    if (!res.ok) {
      throw new Error(`Instabox API ${endpoint} failed with HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }

  static async create(options: SandboxCreateOptions): Promise<InstaboxSandboxSession> {
    const apiKey = process.env.INSTABOX_API_KEY?.trim();
    if (!apiKey) {
      throw new Error(
        "INSTABOX_API_KEY is not configured. Set INSTABOX_API_KEY to use Instabox VMs.",
      );
    }

    const res = await fetch(`${INSTABOX_API_BASE}/boxes`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: `harness-lab-${options.role}-${options.experimentId.slice(0, 8)}`,
        image: "node:22",
      }),
    });

    if (!res.ok) {
      throw new Error(`Instabox box creation failed with HTTP ${res.status}`);
    }
    const box = (await res.json()) as { id: string; preview_url?: string };
    const session = new InstaboxSandboxSession(
      box.id,
      apiKey,
      new Map(),
      box.preview_url,
    );

    const entries = await fs.readdir(options.sourceWorkspaceDir, {
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (entry.isFile()) {
        const content = await fs.readFile(
          path.join(options.sourceWorkspaceDir, entry.name),
          "utf8",
        );
        await session.writeFile(entry.name, content);
        session.baselineContents.set(entry.name, content);
      }
    }

    return session;
  }

  async readFile(relativePath: string): Promise<string> {
    const data = await this.request<{ content: string }>(
      `/boxes/${this.id}/files?path=${encodeURIComponent(`/workspace/${relativePath}`)}`,
      { method: "GET" },
    );
    return data.content;
  }

  async writeFile(relativePath: string, content: string): Promise<void> {
    await this.request(`/boxes/${this.id}/files`, {
      method: "PUT",
      body: JSON.stringify({
        path: `/workspace/${relativePath}`,
        content,
      }),
    });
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
    const res = await this.request<{
      exit_code: number;
      stdout: string;
      stderr: string;
    }>(`/boxes/${this.id}/exec`, {
      method: "POST",
      body: JSON.stringify({
        command,
        cwd: this.workspaceRoot,
        timeout_ms: timeoutMs,
      }),
    });
    return {
      exitCode: res.exit_code,
      stdout: res.stdout,
      stderr: res.stderr,
      timedOut: false,
      durationMs: Date.now() - started,
    };
  }

  async listFiles(): Promise<string[]> {
    const res = await this.exec(
      "find /workspace -maxdepth 5 -type f ! -path '*/node_modules/*' | sed 's|^/workspace/||' | sort",
    );
    return res.stdout
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
  }

  async getDiffSummary(): Promise<FileDiffSummary> {
    const files = await this.listFiles();
    const changedFiles: string[] = [];
    for (const rel of files) {
      const curr = await this.readFile(rel).catch(() => "");
      if (this.baselineContents.get(rel) !== curr) {
        changedFiles.push(rel);
      }
    }
    return {
      changedFiles,
      unifiedDiff: changedFiles.map((f) => `modified: ${f}`).join("\n"),
    };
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
    await fetch(`${INSTABOX_API_BASE}/boxes/${this.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${this.apiKey}` },
    }).catch(() => {});
  }
}
