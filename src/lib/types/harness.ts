export type ModelProvider = "anthropic" | "openai" | "google" | "openai-compatible";

export type ToolExecutionMode = "sequential" | "parallel";

export type SandboxBackend = "daytona" | "instabox" | "local-isolated";

export type MemoryMode = "cold" | "warm" | "held_out";

export type ExperimentRunMode = "live" | "replay";

export type ModuleId =
  | "plan_mode"
  | "goal_mode"
  | "parallel_tools"
  | "code_search"
  | "multi_edit"
  | "diff_inspector"
  | "read_before_edit"
  | "verification_loop"
  | "context_compaction"
  | "anchor_browser"
  | "firecrawl_docs"
  | "supermemory";

export type ModuleCategory =
  | "planning"
  | "execution"
  | "coding"
  | "verification"
  | "browser"
  | "docs"
  | "memory";

export type PartnerId =
  | "convex"
  | "daytona"
  | "supermemory"
  | "anchorbrowser"
  | "firecrawl"
  | "mastra"
  | "instabox"
  | "sentry"
  | "workos"
  | "composio";

export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high";

export interface ModelConfig {
  provider: ModelProvider;
  modelId: string;
  temperature: number;
  maxTokens: number;
  thinkingLevel?: ThinkingLevel;
  baseUrl?: string;
}

export interface CustomTaskInput {
  title: string;
  instructions: string;
  githubRepo?: { repository: string; commitSha: string };
  starterFileName?: string;
  starterFileContent?: string;
  verifyCommand?: string;
}

export interface ExecutionBudgets {
  maxTurns: number;
  maxToolCalls: number;
  timeoutMs: number;
  maxCostUsd: number;
}

export interface HarnessConfig {
  id?: string;
  name: string;
  slug: string;
  version: number;
  parentSlug?: string;
  description: string;
  systemPrompt: string;
  model: ModelConfig;
  toolExecutionMode: ToolExecutionMode;
  enabledModules: ModuleId[];
  moduleOptions: Record<string, Record<string, string | number | boolean>>;
  budgets: ExecutionBudgets;
}

export interface ModuleDefinition {
  id: ModuleId;
  name: string;
  shortLabel: string;
  category: ModuleCategory;
  partnerId?: PartnerId;
  description: string;
  effectSummary: string;
  envVarsRequired: string[];
  defaultOptions: Record<string, string | number | boolean>;
  /** Changes Pi Agent toolExecution mode when enabled. */
  changesExecutionMode?: ToolExecutionMode;
}

export interface ConfigDiffItem {
  field: string;
  category: "model" | "prompt" | "execution" | "module" | "budget";
  baselineValue: string;
  challengerValue: string;
}

export interface TaskManifest {
  slug: string;
  title: string;
  category: "react-ui-bugfix" | "docs-implementation" | "memory-followup" | "backend-regression" | "repo-navigation" | "custom";
  difficulty: "intermediate" | "advanced";
  description: string;
  instructions: string;
  workspaceDir: string;
  graderDir: string;
  baseCommit: string;
  snapshotHash: string;
  evaluatorVersion: string;
  memoryFollowUpOf?: string;
  recommendedModules: ModuleId[];
  /** Optional default memory mode suggested when selecting this task. */
  defaultMemoryMode?: MemoryMode;
  /** Project conventions seeded into Supermemory when memoryMode is warm or held_out. */
  warmMemoryNotes?: string[];
  previewPort?: number;
  previewCommand?: string;
}

export interface RunMetrics {
  elapsedMs: number;
  modelCalls: number;
  toolCalls: number;
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  reasoningTokens: number | null;
  estimatedCostUsd: number | null;
}

export interface EvalCheckResult {
  id: string;
  name: string;
  category: "functional" | "ui" | "regression" | "security";
  passed: boolean;
  durationMs: number;
  detail: string;
}

export interface EvaluationResult {
  passed: boolean;
  score: number;
  totalChecks: number;
  passedChecks: number;
  evaluatorVersion: string;
  summary: string;
  checks: EvalCheckResult[];
}

export type RunEventKind =
  | "lifecycle"
  | "thought"
  | "tool_start"
  | "tool_end"
  | "terminal"
  | "file_change"
  | "browser"
  | "memory"
  | "docs"
  | "eval"
  | "error";

export interface RunEventRecord {
  seq: number;
  timestamp: number;
  kind: RunEventKind;
  title: string;
  detail: string;
  toolName?: string;
  payloadJson?: string;
}

export interface PartnerReadiness {
  id: PartnerId;
  name: string;
  role: string;
  configured: boolean;
  requiredEnvVars: string[];
  missingEnvVars: string[];
  mode: "configured" | "unconfigured";
  evidence?: {
    status: "observed" | "failed" | "untested";
    detail: string;
    source?: "public-live" | "mock-contract";
    observedAt?: number;
    successes?: number;
    failures?: number;
    experimentId?: string;
    inspectedRuns?: number;
  };
  docsUrl: string;
}

export interface ExperimentIntegrityRecord {
  taskSlug: string;
  baseCommit: string;
  snapshotHash: string;
  instructionsHash: string;
  evaluatorVersion: string;
  sandboxBackend: SandboxBackend;
  memoryMode: MemoryMode;
  changedVariables: ConfigDiffItem[];
  multiVariableWarning: boolean;
}
