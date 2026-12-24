import {
  Agent,
  type AgentEvent,
  type AgentMessage,
  type AgentTool,
  type StreamFn,
} from "@earendil-works/pi-agent-core";
import { createModels, type Api, type Model } from "@earendil-works/pi-ai";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { googleProvider } from "@earendil-works/pi-ai/providers/google";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { obj, opt, str, num } from "@earendil-works/pi-schema";
import { inspectUrlWithAnchorBrowser } from "@/lib/partners/anchorbrowser";
import { fetchReadOnlyGitHubContext } from "@/lib/partners/composio";
import {
  fetchDocsWithFirecrawl,
  searchDocsWithFirecrawl,
} from "@/lib/partners/firecrawl";
import { runRevylVisualVerification } from "@/lib/partners/revyl";
import type { SandboxSession } from "@/lib/partners/sandbox";
import { captureRedactedError, tracePartnerCall } from "@/lib/partners/sentry";
import {
  createSupermemoryAdapter,
  isSupermemoryConfigured,
} from "@/lib/partners/supermemory";
import type {
  HarnessConfig,
  ModuleId,
  RunEventKind,
  RunMetrics,
} from "@/lib/types/harness";

export interface PiRunEventPayload {
  kind: RunEventKind;
  title: string;
  detail: string;
  toolName?: string;
  payloadJson?: string;
}

export interface PiRunOptions {
  experimentId: string;
  role: "baseline" | "challenger";
  harness: HarnessConfig;
  taskInstructions: string;
  sandbox: SandboxSession;
  memoryNamespace?: string;
  signal?: AbortSignal;
  onEvent: (event: PiRunEventPayload) => void | Promise<void>;
  onMetricsUpdate?: (metrics: RunMetrics) => void | Promise<void>;
  onFileChanged?: (relativePath: string) => void | Promise<void>;
  onMemoryOp?: (op: {
    namespace: string;
    operation: "write" | "search";
    provider: "supermemory" | "local";
    summary: string;
    resultCount: number;
  }) => void | Promise<void>;
  /** Optional custom model + streamFn override for deterministic automated tests. */
  testOverride?: {
    model: Model<Api>;
    streamFn: StreamFn;
  };
}

export interface PiRunResult {
  metrics: RunMetrics;
  finalResponse: string;
  stoppedReason: "completed" | "budget_exceeded" | "aborted" | "error";
  errorMessage?: string;
}

function buildEffectiveSystemPrompt(harness: HarnessConfig): string {
  const parts = [harness.systemPrompt.trim()];
  const enabled = new Set<ModuleId>(harness.enabledModules);

  if (enabled.has("planning_scratchpad")) {
    parts.push(
      "Module enabled (Planning Scratchpad): Use the `plan` tool to record your diagnosis, files to modify, and verification plan before making broad edits.",
    );
  }
  if (enabled.has("verification_loop")) {
    parts.push(
      "Module enabled (Verification Loop): After modifying source files, run `verify_workspace` to verify tests pass before concluding.",
    );
  }
  if (enabled.has("supermemory")) {
    parts.push(
      "Module enabled (Supermemory): Use `memory_search` to check prior project conventions in this experiment namespace and `memory_save` to store reusable findings.",
    );
  }
  if (enabled.has("anchor_browser")) {
    parts.push(
      "Module enabled (Anchor Browser): Use `browser_inspect` to inspect live preview DOM/console behavior when debugging UI issues.",
    );
  }
  if (enabled.has("firecrawl_docs")) {
    parts.push(
      "Module enabled (Firecrawl Docs): Use `docs_fetch` or `docs_search` to retrieve external specification Markdown before implementing.",
    );
  }
  if (enabled.has("composio_github")) {
    parts.push(
      "Module enabled (Composio GitHub): Use `github_context` for read-only repository or issue context when relevant.",
    );
  }
  if (enabled.has("revyl_visual_verify")) {
    parts.push(
      "Module enabled (Revyl Visual Verification): Use `visual_verify` against the preview URL to validate layout assertions.",
    );
  }

  return parts.join("\n\n");
}

function resolveModelAndStream(harness: HarnessConfig): {
  model: Model<Api>;
  streamFn: StreamFn;
} {
  const models = createModels();
  const { provider, modelId } = harness.model;

  if (provider === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      throw new Error(
        "ANTHROPIC_API_KEY is not set on the server. Add it to .env.local to run live Anthropic experiments.",
      );
    }
    models.setProvider(anthropicProvider());
  } else if (provider === "openai") {
    if (!process.env.OPENAI_API_KEY?.trim()) {
      throw new Error(
        "OPENAI_API_KEY is not set on the server. Add it to .env.local to run live OpenAI experiments.",
      );
    }
    models.setProvider(openaiProvider());
  } else if (provider === "google") {
    if (!process.env.GEMINI_API_KEY?.trim() && !process.env.GOOGLE_API_KEY?.trim()) {
      throw new Error(
        "GEMINI_API_KEY is not set on the server. Add it to .env.local to run live Google Gemini experiments.",
      );
    }
    models.setProvider(googleProvider());
  } else {
    throw new Error(
      `Provider "${provider}" requires a configured OpenAI-compatible provider adapter.`,
    );
  }

  const found = models.getModel(provider, modelId);
  if (!found) {
    throw new Error(
      `Model "${modelId}" was not found for provider "${provider}" in @earendil-works/pi-ai.`,
    );
  }

  return {
    model: found as Model<Api>,
    streamFn: models.streamSimple.bind(models) as StreamFn,
  };
}

function buildCoreTools(
  sandbox: SandboxSession,
  emit: (event: PiRunEventPayload) => void,
  onFileChanged?: (relativePath: string) => void,
): AgentTool<any, any>[] {
  const readParams = obj({
    path: str({ description: "Workspace-relative file path to read." }),
  });

  const writeParams = obj({
    path: str({ description: "Workspace-relative file path to write." }),
    content: str({ description: "Complete file contents to write." }),
  });

  const editParams = obj({
    path: str({ description: "Workspace-relative file path to edit." }),
    oldText: str({ description: "Exact existing text snippet to replace." }),
    newText: str({ description: "Replacement text snippet." }),
  });

  const bashParams = obj({
    command: str({ description: "Shell command to run inside the isolated sandbox." }),
  });

  const readTool: AgentTool<typeof readParams> = {
    name: "read",
    label: "Read File",
    description: "Read a file from the isolated workspace.",
    parameters: readParams,
    async execute(_id, params) {
      const content = await sandbox.readFile(params.path);
      return {
        content: [{ type: "text", text: content }],
        details: { path: params.path, bytes: content.length },
      };
    },
  };

  const writeTool: AgentTool<typeof writeParams> = {
    name: "write",
    label: "Write File",
    description: "Create or overwrite a file in the isolated workspace.",
    parameters: writeParams,
    async execute(_id, params) {
      await sandbox.writeFile(params.path, params.content);
      onFileChanged?.(params.path);
      emit({
        kind: "file_change",
        title: `write ${params.path}`,
        detail: `Wrote ${params.content.length} bytes to ${params.path}`,
        toolName: "write",
      });
      return {
        content: [{ type: "text", text: `Wrote ${params.path} (${params.content.length} chars).` }],
        details: { path: params.path, bytes: params.content.length },
      };
    },
  };

  const editTool: AgentTool<typeof editParams> = {
    name: "edit",
    label: "Edit File",
    description: "Replace an exact text snippet in an existing workspace file.",
    parameters: editParams,
    async execute(_id, params) {
      const res = await sandbox.editFile(params.path, params.oldText, params.newText);
      onFileChanged?.(params.path);
      emit({
        kind: "file_change",
        title: `edit ${params.path}`,
        detail: `Applied ${res.replacements} replacement in ${params.path}`,
        toolName: "edit",
      });
      return {
        content: [{ type: "text", text: `Edited ${params.path} (${res.replacements} replacement).` }],
        details: { path: params.path, replacements: res.replacements },
      };
    },
  };

  const bashTool: AgentTool<typeof bashParams> = {
    name: "bash",
    label: "Run Shell Command",
    description:
      "Run a bash command inside the isolated workspace (working directory is already the workspace root; use relative paths).",
    parameters: bashParams,
    async execute(_id, params) {
      const res = await sandbox.exec(params.command, 25_000);
      const output = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
      emit({
        kind: "terminal",
        title: `$ ${params.command}`,
        detail: output.slice(0, 1200) || `(exit ${res.exitCode}, no output)`,
        toolName: "bash",
        payloadJson: JSON.stringify({ exitCode: res.exitCode, durationMs: res.durationMs }),
      });
      return {
        content: [
          {
            type: "text",
            text: `Exit code: ${res.exitCode}\n${output || "(no output)"}`,
          },
        ],
        details: res,
        isError: res.exitCode !== 0,
      };
    },
  };

  return [readTool, writeTool, editTool, bashTool];
}

function buildOptionalModuleTools(options: {
  enabledModules: Set<ModuleId>;
  sandbox: SandboxSession;
  memoryNamespace: string;
  emit: (event: PiRunEventPayload) => void;
  onMemoryOp?: PiRunOptions["onMemoryOp"];
}): AgentTool<any, any>[] {
  const tools: AgentTool<any, any>[] = [];
  const { enabledModules, sandbox, memoryNamespace, emit, onMemoryOp } = options;

  if (enabledModules.has("planning_scratchpad")) {
    const planParams = obj({
      hypothesis: str({ description: "Root cause or design summary." }),
      steps: str({ description: "Ordered implementation and verification steps." }),
    });
    const planTool: AgentTool<typeof planParams> = {
      name: "plan",
      label: "Update Plan",
      description: "Record structured plan steps before editing files.",
      parameters: planParams,
      async execute(_id, params) {
        emit({
          kind: "thought",
          title: "Plan updated",
          detail: `${params.hypothesis}\n${params.steps}`.slice(0, 1200),
          toolName: "plan",
        });
        return {
          content: [{ type: "text", text: "Plan recorded." }],
          details: params,
        };
      },
    };
    tools.push(planTool);
  }

  if (enabledModules.has("verification_loop")) {
    const verifyParams = obj({
      command: opt(str({ description: "Test command to run (default: npm test)." })),
    });
    const verifyTool: AgentTool<typeof verifyParams> = {
      name: "verify_workspace",
      label: "Verify Workspace",
      description: "Run workspace test command and report structured pass/fail status.",
      parameters: verifyParams,
      async execute(_id, params) {
        const cmd = params.command?.trim() || "npm test";
        const res = await sandbox.exec(cmd, 30_000);
        const output = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
        emit({
          kind: "eval",
          title: `verify: ${cmd} (exit ${res.exitCode})`,
          detail: output.slice(0, 1200) || "(no output)",
          toolName: "verify_workspace",
        });
        return {
          content: [
            {
              type: "text",
              text: `Verification exit=${res.exitCode}\n${output}`,
            },
          ],
          details: res,
          isError: res.exitCode !== 0,
        };
      },
    };
    tools.push(verifyTool);
  }

  if (enabledModules.has("supermemory")) {
    const searchParams = obj({
      query: str({ description: "Query to search isolated project memory." }),
      limit: opt(num({ description: "Max memory results (default 5)." })),
    });
    const saveParams = obj({
      note: str({ description: "Project convention or insight to store." }),
    });

    const memorySearchTool: AgentTool<typeof searchParams> = {
      name: "memory_search",
      label: "Supermemory Search",
      description: "Search namespace-isolated project memory in Supermemory.",
      parameters: searchParams,
      async execute(_id, params) {
        if (!isSupermemoryConfigured()) {
          const msg = "Supermemory unavailable: SUPERMEMORY_API_KEY is not configured.";
          emit({ kind: "memory", title: "memory_search unavailable", detail: msg, toolName: "memory_search" });
          return { content: [{ type: "text", text: msg }], details: { configured: false }, isError: true };
        }
        const adapter = createSupermemoryAdapter(memoryNamespace);
        const results = await tracePartnerCall("supermemory.search", "supermemory", () =>
          adapter.search(params.query, params.limit ?? 5),
        );
        emit({
          kind: "memory",
          title: `Supermemory search (${results.length} hits)`,
          detail: `Namespace ${memoryNamespace} | query: ${params.query}`,
          toolName: "memory_search",
        });
        await onMemoryOp?.({
          namespace: memoryNamespace,
          operation: "search",
          provider: "supermemory",
          summary: params.query,
          resultCount: results.length,
        });
        return {
          content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
          details: { count: results.length, namespace: memoryNamespace },
        };
      },
    };

    const memorySaveTool: AgentTool<typeof saveParams> = {
      name: "memory_save",
      label: "Supermemory Save",
      description: "Save a reusable project convention into this experiment's isolated Supermemory namespace.",
      parameters: saveParams,
      async execute(_id, params) {
        if (!isSupermemoryConfigured()) {
          const msg = "Supermemory unavailable: SUPERMEMORY_API_KEY is not configured.";
          emit({ kind: "memory", title: "memory_save unavailable", detail: msg, toolName: "memory_save" });
          return { content: [{ type: "text", text: msg }], details: { configured: false }, isError: true };
        }
        const adapter = createSupermemoryAdapter(memoryNamespace);
        const saved = await tracePartnerCall("supermemory.save", "supermemory", () =>
          adapter.save(params.note),
        );
        emit({
          kind: "memory",
          title: "Supermemory saved note",
          detail: `Namespace ${memoryNamespace} | id=${saved.id}`,
          toolName: "memory_save",
        });
        await onMemoryOp?.({
          namespace: memoryNamespace,
          operation: "write",
          provider: "supermemory",
          summary: params.note.slice(0, 240),
          resultCount: 1,
        });
        return {
          content: [{ type: "text", text: `Saved memory ${saved.id} in namespace ${memoryNamespace}.` }],
          details: saved,
        };
      },
    };

    tools.push(memorySearchTool, memorySaveTool);
  }

  if (enabledModules.has("anchor_browser")) {
    const browserParams = obj({
      url: str({ description: "Preview URL to inspect." }),
      task: str({ description: "What DOM/UI/console behavior to inspect." }),
    });
    const browserTool: AgentTool<typeof browserParams> = {
      name: "browser_inspect",
      label: "Anchor Browser Inspect",
      description: "Inspect a live preview URL using Anchor Browser.",
      parameters: browserParams,
      async execute(_id, params) {
        try {
          const result = await tracePartnerCall("anchorbrowser.inspect", "anchorbrowser", () =>
            inspectUrlWithAnchorBrowser({ url: params.url, task: params.task }),
          );
          emit({
            kind: "browser",
            title: `Anchor Browser: ${params.url}`,
            detail: result.summary.slice(0, 1000),
            toolName: "browser_inspect",
          });
          return {
            content: [{ type: "text", text: result.summary }],
            details: result,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          emit({ kind: "browser", title: "Anchor Browser unavailable", detail: msg, toolName: "browser_inspect" });
          return { content: [{ type: "text", text: msg }], details: { error: msg }, isError: true };
        }
      },
    };
    tools.push(browserTool);
  }

  if (enabledModules.has("firecrawl_docs")) {
    const fetchParams = obj({
      url: str({ description: "Documentation URL to scrape as Markdown." }),
    });
    const searchParams = obj({
      query: str({ description: "Documentation search query." }),
    });
    const docsFetchTool: AgentTool<typeof fetchParams> = {
      name: "docs_fetch",
      label: "Firecrawl Fetch Docs",
      description: "Fetch clean Markdown from an external documentation URL using Firecrawl.",
      parameters: fetchParams,
      async execute(_id, params) {
        try {
          const res = await tracePartnerCall("firecrawl.scrape", "firecrawl", () =>
            fetchDocsWithFirecrawl(params.url),
          );
          emit({
            kind: "docs",
            title: `Firecrawl scraped ${params.url}`,
            detail: `${res.title ?? "Untitled"} (${res.markdown.length} chars)`,
            toolName: "docs_fetch",
          });
          return {
            content: [{ type: "text", text: res.markdown }],
            details: { url: res.url, title: res.title, chars: res.markdown.length },
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          emit({ kind: "docs", title: "Firecrawl unavailable", detail: msg, toolName: "docs_fetch" });
          return { content: [{ type: "text", text: msg }], details: { error: msg }, isError: true };
        }
      },
    };
    const docsSearchTool: AgentTool<typeof searchParams> = {
      name: "docs_search",
      label: "Firecrawl Search Docs",
      description: "Search external technical documentation using Firecrawl.",
      parameters: searchParams,
      async execute(_id, params) {
        try {
          const results = await tracePartnerCall("firecrawl.search", "firecrawl", () =>
            searchDocsWithFirecrawl(params.query, 3),
          );
          emit({
            kind: "docs",
            title: `Firecrawl search: ${params.query}`,
            detail: `${results.length} results retrieved`,
            toolName: "docs_search",
          });
          return {
            content: [{ type: "text", text: JSON.stringify(results, null, 2) }],
            details: { count: results.length },
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          emit({ kind: "docs", title: "Firecrawl search unavailable", detail: msg, toolName: "docs_search" });
          return { content: [{ type: "text", text: msg }], details: { error: msg }, isError: true };
        }
      },
    };
    tools.push(docsFetchTool, docsSearchTool);
  }

  if (enabledModules.has("composio_github")) {
    const ghParams = obj({
      owner: str({ description: "GitHub repository owner." }),
      repo: str({ description: "GitHub repository name." }),
      issueNumber: opt(num({ description: "Optional specific issue number." })),
    });
    const ghTool: AgentTool<typeof ghParams> = {
      name: "github_context",
      label: "Composio GitHub Context",
      description: "Fetch authorized read-only GitHub repository or issue context via Composio.",
      parameters: ghParams,
      async execute(_id, params) {
        try {
          const res = await tracePartnerCall("composio.github", "composio", () =>
            fetchReadOnlyGitHubContext({
              owner: params.owner,
              repo: params.repo,
              issueNumber: params.issueNumber,
            }),
          );
          emit({
            kind: "docs",
            title: `Composio GitHub: ${res.repo}`,
            detail: `Read-only action ${res.action} completed`,
            toolName: "github_context",
          });
          return {
            content: [{ type: "text", text: JSON.stringify(res.data, null, 2).slice(0, 6000) }],
            details: { repo: res.repo, action: res.action },
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          emit({ kind: "docs", title: "Composio unavailable", detail: msg, toolName: "github_context" });
          return { content: [{ type: "text", text: msg }], details: { error: msg }, isError: true };
        }
      },
    };
    tools.push(ghTool);
  }

  if (enabledModules.has("revyl_visual_verify")) {
    const revylParams = obj({
      url: str({ description: "Live preview URL to visually verify against verify.config.ts." }),
    });
    const revylTool: AgentTool<typeof revylParams> = {
      name: "visual_verify",
      label: "Revyl Visual Verify",
      description: "Run Revyl visual verification checks defined in verify.config.ts.",
      parameters: revylParams,
      async execute(_id, params) {
        const report = await tracePartnerCall("revyl.verify", "revyl", () =>
          runRevylVisualVerification(params.url),
        );
        emit({
          kind: "browser",
          title: `Revyl visual verify: ${report.status}`,
          detail: `${report.checks.filter((c) => c.passed).length}/${report.checks.length} checks passed`,
          toolName: "visual_verify",
        });
        return {
          content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
          details: report,
          isError: report.status !== "passed",
        };
      },
    };
    tools.push(revylTool);
  }

  return tools;
}

/**
 * Safely compacts a Pi AgentMessage transcript without ever splitting an
 * assistant `toolCall` message from its immediately following `toolResult` messages.
 * Preserves all leading system messages and the initial user prompt.
 */
export function compactMessagesSafely(
  messages: AgentMessage[],
  keepRecentTurns = 6,
  maxToolResultChars = 3200,
): AgentMessage[] {
  // 1. Preserve leading system messages + initial user task prompt
  let idx = 0;
  const prefix: AgentMessage[] = [];
  while (idx < messages.length && messages[idx].role === "system") {
    prefix.push(messages[idx]);
    idx += 1;
  }
  if (idx < messages.length && messages[idx].role === "user") {
    prefix.push(messages[idx]);
    idx += 1;
  }

  // 2. Group remaining messages into atomic turn groups so toolCall + toolResult pairs stay intact
  const groups: AgentMessage[][] = [];
  while (idx < messages.length) {
    const current = messages[idx];
    if (current.role === "assistant") {
      const group: AgentMessage[] = [current];
      idx += 1;
      while (idx < messages.length && messages[idx].role === "toolResult") {
        group.push(messages[idx]);
        idx += 1;
      }
      groups.push(group);
    } else if (current.role === "toolResult") {
      // Drop any orphaned toolResult not preceded by an assistant message
      idx += 1;
    } else {
      groups.push([current]);
      idx += 1;
    }
  }

  const keptGroups =
    groups.length > keepRecentTurns
      ? groups.slice(groups.length - keepRecentTurns)
      : groups;

  // 3. Truncate bulky tool outputs in older kept groups
  const compactedTail = keptGroups.flatMap((group, groupIndex) => {
    const isMostRecent = groupIndex === keptGroups.length - 1;
    if (isMostRecent) return group;
    return group.map((msg) => {
      if (msg.role === "toolResult" && Array.isArray(msg.content)) {
        return {
          ...msg,
          content: msg.content.map((block) =>
            block.type === "text" && block.text.length > maxToolResultChars
              ? {
                  ...block,
                  text: `${block.text.slice(0, maxToolResultChars)}\n...[compacted by context_compaction]`,
                }
              : block,
          ),
        };
      }
      return msg;
    });
  });

  return [...prefix, ...compactedTail];
}

/**
 * Unified modular Pi core runner.
 * Both baseline and challenger configurations execute through this exact same
 * `@earendil-works/pi-agent-core` Agent loop with identical sandbox permissions
 * and budget enforcement.
 */
export async function runPiAgent(options: PiRunOptions): Promise<PiRunResult> {
  const startedAt = Date.now();
  const enabledModules = new Set<ModuleId>(options.harness.enabledModules);
  const memoryNamespace =
    options.memoryNamespace ?? `exp:${options.experimentId}:${options.role}`;

  let modelCalls = 0;
  let toolCalls = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedTokens: number | null = null;
  let reasoningTokens: number | null = null;
  let estimatedCostUsd: number | null = null;
  let finalResponse = "";
  let stoppedReason: PiRunResult["stoppedReason"] = "completed";
  let errorMessage: string | undefined;

  const safeEmit = (payload: PiRunEventPayload) => {
    void Promise.resolve(options.onEvent(payload)).catch(() => {});
  };

  const safeFileChanged = (relPath: string) => {
    if (options.onFileChanged) {
      void Promise.resolve(options.onFileChanged(relPath)).catch(() => {});
    }
  };

  const snapshotMetrics = (): RunMetrics => ({
    elapsedMs: Date.now() - startedAt,
    modelCalls,
    toolCalls,
    inputTokens,
    outputTokens,
    cachedTokens,
    reasoningTokens,
    estimatedCostUsd,
  });

  const emitMetrics = () => {
    if (options.onMetricsUpdate) {
      void Promise.resolve(options.onMetricsUpdate(snapshotMetrics())).catch(() => {});
    }
  };

  const { model, streamFn } =
    options.testOverride ?? resolveModelAndStream(options.harness);

  const tools: AgentTool<any, any>[] = [
    ...buildCoreTools(options.sandbox, safeEmit, safeFileChanged),
    ...buildOptionalModuleTools({
      enabledModules,
      sandbox: options.sandbox,
      memoryNamespace,
      emit: safeEmit,
      onMemoryOp: options.onMemoryOp,
    }),
  ];

  const toolExecution = enabledModules.has("parallel_tools")
    ? "parallel"
    : options.harness.toolExecutionMode;

  const maxTurns = options.harness.budgets.maxTurns;
  const maxToolCalls = options.harness.budgets.maxToolCalls;

  const compactContext = enabledModules.has("context_compaction")
    ? async (messages: AgentMessage[]): Promise<AgentMessage[]> =>
        compactMessagesSafely(messages, 6, 3200)
    : undefined;

  const agent = new Agent({
    initialState: {
      systemPrompt: buildEffectiveSystemPrompt(options.harness),
      model,
      thinkingLevel: options.harness.model.thinkingLevel ?? "off",
      tools,
    },
    streamFn,
    toolExecution,
    transformContext: compactContext,
    beforeToolCall: async ({ toolCall }) => {
      if (toolCalls >= maxToolCalls) {
        stoppedReason = "budget_exceeded";
        return {
          block: true,
          reason: `Tool call budget reached (${maxToolCalls}). Stop and summarize your work.`,
          terminate: true,
        };
      }
      toolCalls += 1;
      emitMetrics();
      safeEmit({
        kind: "tool_start",
        title: `call ${toolCall.name}`,
        detail: JSON.stringify(toolCall.arguments).slice(0, 600),
        toolName: toolCall.name,
      });
      return undefined;
    },
    afterToolCall: async ({ toolCall, isError }) => {
      emitMetrics();
      safeEmit({
        kind: "tool_end",
        title: `${toolCall.name} ${isError ? "failed" : "ok"}`,
        detail: isError ? "Tool returned an error result." : "Tool completed.",
        toolName: toolCall.name,
      });
      return undefined;
    },
    finishTurn: async () => {
      if (modelCalls >= maxTurns) {
        stoppedReason = "budget_exceeded";
        return { action: "end" };
      }
      return undefined;
    },
  });

  const onAbort = () => {
    stoppedReason = "aborted";
    agent.abort();
  };
  options.signal?.addEventListener("abort", onAbort, { once: true });

  const timeoutHandle = setTimeout(() => {
    stoppedReason = "budget_exceeded";
    agent.abort();
  }, options.harness.budgets.timeoutMs);

  const unsubscribe = agent.subscribe((event: AgentEvent) => {
    if (event.type === "message_end" && event.message.role === "assistant") {
      modelCalls += 1;
      const usage = event.message.usage;
      if (usage) {
        const turnInput =
          (typeof usage.input === "number" ? usage.input : 0) +
          (typeof usage.cacheRead === "number" ? usage.cacheRead : 0) +
          (typeof usage.cacheWrite === "number" ? usage.cacheWrite : 0);
        if (
          typeof usage.input === "number" ||
          typeof usage.cacheRead === "number" ||
          typeof usage.cacheWrite === "number"
        ) {
          inputTokens = (inputTokens ?? 0) + turnInput;
        }
        if (typeof usage.output === "number") {
          outputTokens = (outputTokens ?? 0) + usage.output;
        }
        if (typeof usage.cacheRead === "number") {
          cachedTokens = (cachedTokens ?? 0) + usage.cacheRead;
        }
        if (usage.cost && typeof usage.cost.total === "number") {
          estimatedCostUsd = Number(
            ((estimatedCostUsd ?? 0) + usage.cost.total).toFixed(6),
          );
        }
      }
      emitMetrics();
      const textBlocks = event.message.content
        .filter((b): b is { type: "text"; text: string } => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      if (textBlocks) {
        finalResponse = textBlocks;
        safeEmit({
          kind: "thought",
          title: `Model turn ${modelCalls}`,
          detail: textBlocks.slice(0, 1200),
        });
      }
      if (event.message.stopReason === "error") {
        stoppedReason = "error";
        errorMessage = event.message.errorMessage ?? "Model returned an error.";
      }
    }
  });

  try {
    safeEmit({
      kind: "lifecycle",
      title: `Pi agent started (${toolExecution}, ${tools.length} tools)`,
      detail: `Model: ${options.harness.model.provider}/${options.harness.model.modelId} | Modules: ${options.harness.enabledModules.join(", ") || "baseline only"}`,
    });

    await agent.prompt(options.taskInstructions);
  } catch (err) {
    const reason = stoppedReason as PiRunResult["stoppedReason"];
    if (reason !== "aborted" && reason !== "budget_exceeded") {
      stoppedReason = "error";
      errorMessage = err instanceof Error ? err.message : String(err);
      captureRedactedError(err, {
        experimentId: options.experimentId,
        role: options.role,
      });
    }
  } finally {
    clearTimeout(timeoutHandle);
    options.signal?.removeEventListener("abort", onAbort);
    unsubscribe();
  }

  return {
    metrics: {
      elapsedMs: Date.now() - startedAt,
      modelCalls,
      toolCalls,
      inputTokens,
      outputTokens,
      cachedTokens,
      reasoningTokens,
      estimatedCostUsd,
    },
    finalResponse,
    stoppedReason,
    errorMessage,
  };
}
