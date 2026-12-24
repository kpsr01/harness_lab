import type { SandboxBackend } from "@/lib/types/harness";

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}

export interface FileDiffSummary {
  changedFiles: string[];
  unifiedDiff: string;
}

export interface SandboxSession {
  readonly id: string;
  readonly backend: SandboxBackend;
  readonly workspaceRoot: string;
  readonly previewUrl?: string;

  readFile(relativePath: string): Promise<string>;
  writeFile(relativePath: string, content: string): Promise<void>;
  editFile(
    relativePath: string,
    oldText: string,
    newText: string,
  ): Promise<{ replacements: number }>;
  exec(command: string, timeoutMs?: number): Promise<ExecResult>;
  listFiles(): Promise<string[]>;
  getDiffSummary(): Promise<FileDiffSummary>;
  /** Exports current workspace files to a host temp dir for independent hidden grading. */
  exportWorkspaceTo(targetDir: string): Promise<void>;
  destroy(): Promise<void>;
}

export interface SandboxCreateOptions {
  experimentId: string;
  role: "baseline" | "challenger";
  sourceWorkspaceDir: string;
  previewPort?: number;
  previewCommand?: string;
  blockOutbound?: boolean;
  grading?: boolean;
}

export const BLOCKED_ENV_PATTERNS = [
  /KEY/i,
  /TOKEN/i,
  /SECRET/i,
  /PASSWORD/i,
  /CONVEX/i,
  /SENTRY/i,
  /DAYTONA/i,
  /SUPERMEMORY/i,
  /FIRECRAWL/i,
  /COMPOSIO/i,
  /ANCHOR/i,
  /INSTABOX/i,
  /REVYL/i,
  /WORKOS/i,
  /GITHUB/i,
  /GH_/i,
  /ANTHROPIC/i,
  /OPENAI/i,
  /GEMINI/i,
  /GOOGLE/i,
];

export function buildSanitizedSandboxEnv(): Record<string, string> {
  const safe: Record<string, string> = {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: "/tmp/harness-sandbox-home",
    NODE_ENV: "test",
    CI: "true",
    TERM: "xterm-256color",
  };
  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (key === "LANG" || key === "LC_ALL" || key === "TZ") {
      safe[key] = value;
    }
  }
  return safe;
}
