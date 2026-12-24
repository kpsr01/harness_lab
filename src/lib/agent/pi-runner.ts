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
import { arr, num, obj, opt, str } from "@earendil-works/pi-schema";
import { measureContext, providerUsage, serializedBytes, totalContextBytes, type ContextTelemetry } from "@/lib/analysis/context-microscope";
import { capRequestedResults, moduleOptionNumber } from "@/lib/modules/registry";
import { inspectUrlWithAnchorBrowser } from "@/lib/partners/anchorbrowser";
import {
  fetchDocsWithFirecrawl,
  searchDocsWithFirecrawl,
} from "@/lib/partners/firecrawl";
import type { SandboxSession } from "@/lib/partners/sandbox";
import { captureRedactedError, tracePartnerCall } from "@/lib/partners/sentry";
import { redactRequestKeys, type ProviderKeys } from "@/lib/security/provider-keys";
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
  /** A request-scoped key for the selected provider; never part of harness config. */
  providerKey?: string;
  taskInstructions: string;
  sandbox: SandboxSession;
  livePreviewUrl?: string;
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

function buildEffectiveSystemPrompt(
  harness: HarnessConfig,
  livePreviewUrl?: string,
): string {
  const parts = [harness.systemPrompt.trim()];
  const enabled = new Set<ModuleId>(harness.enabledModules);

  if (enabled.has("plan_mode")) {
    parts.push(
      "Module active (Plan Mode): You MUST call the `plan` tool first with your root-cause diagnosis, target files, and verification checklist. The direct edit tools (`write`, `edit`, `batch_edit`) are blocked until a plan is recorded. Do not use shell commands to bypass that workflow.",
    );
  }
  if (enabled.has("goal_mode")) {
    parts.push(
      "Module active (/goal Mode): Do not stop after a trivial smoke check. Systematically verify every explicit and subtle requirement, then call `goal_checkpoint` with `status: 'verified_complete'` and a list of verified checks before concluding.",
    );
  }
  if (enabled.has("code_search")) {
    parts.push(
      "Module active (Code Search): Use `find_files` and `grep_files` to inspect the repository quickly instead of verbose shell searches.",
    );
  }
  if (enabled.has("multi_edit")) {
    parts.push(
      "Module active (Atomic Multi-Edit): Use `batch_edit` to apply multiple surgical text edits across files atomically in one turn.",
    );
  }
  if (enabled.has("diff_inspector")) {
    parts.push(
      "Module active (Diff Self-Review): Call `inspect_diff` before finishing to audit every modified file against the task requirements.",
    );
  }
  if (enabled.has("read_before_edit")) {
    parts.push(
      "Module active (Read-Before-Edit Guard): Always `read` a file before calling `edit` on it.",
    );
  }
  if (enabled.has("verification_loop")) {
    parts.push(
      "Module active (Self-Verification Loop): Run `verify_workspace` after modifying files to verify tests pass cleanly.",
    );
  }
  if (enabled.has("supermemory")) {
    parts.push(
      "Module active (Supermemory Project Memory): ALWAYS call `memory_search` early to check for prior session architectural conventions, naming rules, or constraints stored in this project's Supermemory namespace. Use `memory_save` to store reusable findings.",
    );
  }
  if (enabled.has("anchor_browser") && moduleOptionNumber(harness,"anchor_browser","inspectionMode") === 1) {
    parts.push(livePreviewUrl
      ? "Module active (Anchor DOM Code Mode): Use browser_code to run a JavaScript function body in this run's live preview. Use document.querySelectorAll, getComputedStyle, loops, filtering, and safe interaction with this disposable local preview (e.g. click a filter and measure the resulting DOM); return a concise JSON-serializable value. The preview refreshes after edits. Optionally set widths=[360,768,1280] to run the same program sequentially at three actual Chromium viewport widths in ONE session; reset UI state in your program between trials. If a browser response returns HTTP 429, avoid repeated retries. Do not access external URLs or APIs."
      : "Anchor DOM Code Mode requires a live preview; it cannot run for this task.");
  } else if (enabled.has("anchor_browser")) {
    parts.push(
      livePreviewUrl
        ? `Module active (Anchor Browser Live Inspector): A live rendered preview of your workspace is hosted at ${livePreviewUrl} (it updates automatically after each file edit). Use \`browser_inspect\` with this URL to inspect the standard computed CSS and DOM snapshot in headless Chromium.`
        : "Module active (Anchor Browser Live Inspector): Use `browser_inspect` to inspect live preview URLs in headless Chromium for DOM, computed CSS, and console errors.",
    );
  }
  if (enabled.has("firecrawl_docs")) {
    parts.push(
      "Module active (Firecrawl Docs Retrieval): Use `docs_fetch` (for a known URL) or `docs_search` to scrape JS-rendered external documentation into clean Markdown before implementing external specs.",
    );
  }

  return parts.join("\n\n");
}

function resolveModelAndStream(harness: HarnessConfig, providerKey?: string): {
  model: Model<Api>;
  streamFn: StreamFn;
} {
  const models = createModels();
  const { provider, modelId } = harness.model;

  if (provider === "anthropic") {
    if (!process.env.ANTHROPIC_API_KEY?.trim()) {
      throw new Error(
        "ANTHROPIC_API_KEY is not set on the server. Add it to your environment variables to run live Anthropic experiments.",
      );
    }
    models.setProvider(anthropicProvider());
  } else if (provider === "openai") {
    if (!providerKey && !process.env.OPENAI_API_KEY?.trim()) {
      throw new Error(
        "OPENAI_API_KEY is not set on the server. Add it to your environment variables to run live OpenAI experiments.",
      );
    }
    models.setProvider(openaiProvider());
  } else if (provider === "google") {
    if (!providerKey && !process.env.GEMINI_API_KEY?.trim() && !process.env.GOOGLE_API_KEY?.trim()) {
      throw new Error(
        "GEMINI_API_KEY is not set on the server. Add it to your environment variables to run live Google Gemini experiments.",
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
  readFiles: Set<string>,
  onFileChanged?: (relativePath: string) => void | Promise<void>,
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
    command: str({
      description:
        "Shell command to run inside the isolated workspace (working directory is already the workspace root).",
    }),
  });

  const readTool: AgentTool<typeof readParams> = {
    name: "read",
    label: "Read File",
    description: "Read a file from the isolated workspace.",
    parameters: readParams,
    async execute(_id, params) {
      const content = await sandbox.readFile(params.path);
      readFiles.add(params.path.replace(/^\.\//, ""));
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
      readFiles.add(params.path.replace(/^\.\//, ""));
      await Promise.resolve(onFileChanged?.(params.path)).catch(() => {});
      emit({
        kind: "file_change",
        title: `write ${params.path}`,
        detail: `Wrote ${params.content.length} bytes to ${params.path}`,
        toolName: "write",
      });
      return {
        content: [
          {
            type: "text",
            text: `Wrote ${params.path} (${params.content.length} chars).`,
          },
        ],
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
      await Promise.resolve(onFileChanged?.(params.path)).catch(() => {});
      emit({
        kind: "file_change",
        title: `edit ${params.path}`,
        detail: `Applied ${res.replacements} replacement in ${params.path}`,
        toolName: "edit",
      });
      return {
        content: [
          {
            type: "text",
            text: `Edited ${params.path} (${res.replacements} replacement).`,
          },
        ],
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
      await Promise.resolve(onFileChanged?.("*")).catch(() => {});
      const output = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
      emit({
        kind: "terminal",
        title: `$ ${params.command}`,
        detail: output.slice(0, 1200) || `(exit ${res.exitCode}, no output)`,
        toolName: "bash",
        payloadJson: JSON.stringify({
          exitCode: res.exitCode,
          durationMs: res.durationMs,
        }),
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

interface HarnessRuntimeFlags {
  planRecorded: boolean;
  goalVerified: boolean;
  goalSummary: string;
}

function buildOptionalModuleTools(options: {
  harness: HarnessConfig;
  enabledModules: Set<ModuleId>;
  sandbox: SandboxSession;
  livePreviewUrl?: string;
  memoryNamespace: string;
  flags: HarnessRuntimeFlags;
  readFiles: Set<string>;
  onFileChanged?: (relativePath: string) => void | Promise<void>;
  emit: (event: PiRunEventPayload) => void;
  onMemoryOp?: PiRunOptions["onMemoryOp"];
}): AgentTool<any, any>[] {
  const tools: AgentTool<any, any>[] = [];
  const {
    harness,
    enabledModules,
    sandbox,
    livePreviewUrl,
    memoryNamespace,
    flags,
    readFiles,
    onFileChanged,
    emit,
    onMemoryOp,
  } = options;

  if (enabledModules.has("plan_mode")) {
    const planParams = obj({
      hypothesis: str({ description: "Root cause diagnosis or architectural approach." }),
      targetFiles: str({ description: "Comma-separated workspace files to inspect or modify." }),
      steps: str({ description: "Ordered implementation and verification steps." }),
    });
    const planTool: AgentTool<typeof planParams> = {
      name: "plan",
      label: "Plan Mode",
      description:
        "Record your root-cause diagnosis, target files, and verification plan (unlocks file edits in Plan Mode).",
      parameters: planParams,
      async execute(_id, params) {
        flags.planRecorded = true;
        emit({
          kind: "thought",
          title: "Plan Mode recorded (edits unlocked)",
          detail: `Diagnosis: ${params.hypothesis}\nFiles: ${params.targetFiles}\nSteps: ${params.steps}`.slice(
            0,
            1200,
          ),
          toolName: "plan",
        });
        return {
          content: [
            {
              type: "text",
              text: "Plan recorded. File write/edit tools are now unlocked.",
            },
          ],
          details: params,
        };
      },
    };
    tools.push(planTool);
  }

  if (enabledModules.has("goal_mode")) {
    const goalParams = obj({
      status: str({
        description:
          "Either 'in_progress' or 'verified_complete' (only use 'verified_complete' after verifying all requirements).",
      }),
      verifiedChecks: str({
        description: "Summary of concrete checks/tests you executed and confirmed.",
      }),
      remainingGaps: opt(str({ description: "Any remaining edge cases still to fix." })),
    });
    const goalTool: AgentTool<typeof goalParams> = {
      name: "goal_checkpoint",
      label: "/goal Checkpoint",
      description:
        "Report progress toward completing every task requirement in /goal Mode. Call with status='verified_complete' once all requirements are verified.",
      parameters: goalParams,
      async execute(_id, params) {
        const done = params.status.trim().toLowerCase() === "verified_complete";
        if (done) {
          flags.goalVerified = true;
          flags.goalSummary = params.verifiedChecks;
        }
        emit({
          kind: "eval",
          title: done ? "/goal verified complete" : "/goal checkpoint (in progress)",
          detail: `Checks: ${params.verifiedChecks}${params.remainingGaps ? `\nRemaining: ${params.remainingGaps}` : ""}`.slice(
            0,
            1200,
          ),
          toolName: "goal_checkpoint",
        });
        return {
          content: [
            {
              type: "text",
              text: done
                ? "Goal checkpoint marked verified_complete. You may now provide your final response."
                : "Goal checkpoint recorded (in_progress). Continue resolving remaining gaps.",
            },
          ],
          details: params,
        };
      },
    };
    tools.push(goalTool);
  }

  if (enabledModules.has("code_search")) {
    const maxMatches = moduleOptionNumber(harness, "code_search", "maxMatches");
    const findParams = obj({
      contains: opt(str({ description: "Optional substring filter on file paths." })),
    });
    const grepParams = obj({
      pattern: str({ description: "Case-insensitive substring or regex pattern to search." }),
      fileFilter: opt(str({ description: "Optional filename substring filter." })),
    });

    const findFilesTool: AgentTool<typeof findParams> = {
      name: "find_files",
      label: "Find Files",
      description: "List workspace files cleanly without shelling out.",
      parameters: findParams,
      async execute(_id, params) {
        const all = await sandbox.listFiles();
        const needle = params.contains?.trim().toLowerCase();
        const filtered = needle
          ? all.filter((f) => f.toLowerCase().includes(needle))
          : all;
        return {
          content: [{ type: "text", text: filtered.join("\n") || "(no matching files)" }],
          details: { count: filtered.length },
        };
      },
    };

    const grepFilesTool: AgentTool<typeof grepParams> = {
      name: "grep_files",
      label: "Grep Workspace",
      description: "Search across workspace files for matching lines with line numbers.",
      parameters: grepParams,
      async execute(_id, params) {
        const all = await sandbox.listFiles();
        const filter = params.fileFilter?.trim().toLowerCase();
        const files = filter
          ? all.filter((f) => f.toLowerCase().includes(filter))
          : all;
        let regex: RegExp;
        try {
          regex = new RegExp(params.pattern, "i");
        } catch {
          regex = new RegExp(
            params.pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            "i",
          );
        }
        const hits: string[] = [];
        for (const rel of files) {
          const text = await sandbox.readFile(rel).catch(() => "");
          const lines = text.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              hits.push(`${rel}:${i + 1}: ${lines[i].trim()}`);
              if (hits.length >= maxMatches) break;
            }
          }
          if (hits.length >= maxMatches) break;
        }
        return {
          content: [{ type: "text", text: hits.join("\n") || "(no matches found)" }],
          details: { matches: hits.length, matchLimit: maxMatches },
        };
      },
    };
    tools.push(findFilesTool, grepFilesTool);
  }

  if (enabledModules.has("multi_edit")) {
    const batchEditParams = obj({
      edits: arr(
        obj({
          path: str({ description: "Workspace-relative file path." }),
          oldText: str({ description: "Exact text to replace." }),
          newText: str({ description: "Replacement text." }),
        }),
        { description: "List of atomic edits to validate and apply." },
      ),
    });
    const batchEditTool: AgentTool<typeof batchEditParams> = {
      name: "batch_edit",
      label: "Atomic Multi-Edit",
      description:
        "Validate and apply multiple exact text edits across one or more files atomically.",
      parameters: batchEditParams,
      async execute(_id, params) {
        // Pre-validate every edit before writing anything
        const staged = new Map<string, string>();
        for (const item of params.edits) {
          const current = staged.has(item.path)
            ? staged.get(item.path)!
            : await sandbox.readFile(item.path);
          if (!current.includes(item.oldText)) {
            return {
              content: [
                {
                  type: "text",
                  text: `Atomic batch_edit aborted: snippet not found in ${item.path}. No files were modified.`,
                },
              ],
              details: { failedPath: item.path },
              isError: true,
            };
          }
          staged.set(item.path, current.replace(item.oldText, item.newText));
        }

        for (const [filePath, nextContent] of staged.entries()) {
          await sandbox.writeFile(filePath, nextContent);
          readFiles.add(filePath.replace(/^\.\//, ""));
          emit({
            kind: "file_change",
            title: `batch_edit ${filePath}`,
            detail: `Applied atomic batch update (${nextContent.length} bytes)`,
            toolName: "batch_edit",
          });
        }
        await Promise.resolve(onFileChanged?.("*")).catch(() => {});

        return {
          content: [
            {
              type: "text",
              text: `Applied ${params.edits.length} edit(s) across ${staged.size} file(s).`,
            },
          ],
          details: { edits: params.edits.length, files: Array.from(staged.keys()) },
        };
      },
    };
    tools.push(batchEditTool);
  }

  if (enabledModules.has("diff_inspector")) {
    const diffParams = obj({});
    const diffTool: AgentTool<typeof diffParams> = {
      name: "inspect_diff",
      label: "Inspect Workspace Diff",
      description: "Inspect all currently modified workspace files and summary diff.",
      parameters: diffParams,
      async execute() {
        const diff = await sandbox.getDiffSummary();
        return {
          content: [
            {
              type: "text",
              text:
                diff.changedFiles.length === 0
                  ? "No modified files yet."
                  : `Modified files (${diff.changedFiles.length}): ${diff.changedFiles.join(", ")}\n\n${diff.unifiedDiff}`,
            },
          ],
          details: diff,
        };
      },
    };
    tools.push(diffTool);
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
    const topK = moduleOptionNumber(harness, "supermemory", "topK");
    const searchParams = obj({
      query: str({ description: "Query to search isolated project memory." }),
      limit: opt(num({ description: `Max memory results (configured limit: ${topK}).` })),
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
          emit({
            kind: "memory",
            title: "memory_search unavailable",
            detail: msg,
            toolName: "memory_search",
          });
          return {
            content: [{ type: "text", text: msg }],
            details: { configured: false },
            isError: true,
          };
        }
        const adapter = createSupermemoryAdapter(memoryNamespace);
        const results = await tracePartnerCall("supermemory.search", "supermemory", () =>
          adapter.search(params.query, capRequestedResults(params.limit, topK)),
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
      description:
        "Save a reusable project convention into this experiment's isolated Supermemory namespace.",
      parameters: saveParams,
      async execute(_id, params) {
        if (!isSupermemoryConfigured()) {
          const msg = "Supermemory unavailable: SUPERMEMORY_API_KEY is not configured.";
          emit({
            kind: "memory",
            title: "memory_save unavailable",
            detail: msg,
            toolName: "memory_save",
          });
          return {
            content: [{ type: "text", text: msg }],
            details: { configured: false },
            isError: true,
          };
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
          content: [
            {
              type: "text",
              text: `Saved memory ${saved.id} in namespace ${memoryNamespace}.`,
            },
          ],
          details: saved,
        };
      },
    };

    tools.push(memorySearchTool, memorySaveTool);
  }

  if (enabledModules.has("anchor_browser") && moduleOptionNumber(harness,"anchor_browser","inspectionMode") === 1) {
    const codeParams = obj({code: str({description:"JavaScript function body operating on the current preview DOM. Use return to produce a small JSON value. No imports or external network."}), widths:opt(arr(num({description:"Viewport width in CSS pixels (320–1920). Up to three distinct widths; the same body runs sequentially at each width."}))) });
    const codeTool: AgentTool<typeof codeParams> = {
      name:"browser_code",
      label:"Anchor DOM Code Mode",
      description:"Execute a short JavaScript inspection program in the isolated live preview using real Chromium via Anchor CDP; combine DOM/CSS reads, loops and transformations into one tool call.",
      parameters:codeParams,
      async execute(_id, params) {
        if (!livePreviewUrl) return { content:[{type:"text",text:"DOM code mode requires a live task preview."}], details:{error:"missing_preview"}, isError:true };
        try {
          const result = await tracePartnerCall("anchorbrowser.inspect","anchorbrowser",()=>inspectUrlWithAnchorBrowser({
            url:livePreviewUrl,task:"DOM code mode",code:params.code,widths:params.widths,
            viewportWidth:moduleOptionNumber(harness,"anchor_browser","viewportWidth"),
            viewportHeight:moduleOptionNumber(harness,"anchor_browser","viewportHeight"),
          }));
          emit({kind:"browser",title:`Anchor Browser: ${result.url}`,detail:`Returned ${result.summary.length} characters · ${result.summary.slice(0,950)}`,toolName:"browser_code"});
          return {content:[{type:"text",text:result.summary}],details:result};
        } catch (err) {
          const msg=err instanceof Error ? err.message : String(err);
          emit({kind:"browser",title:"Anchor Browser error",detail:msg,toolName:"browser_code"});
          return {content:[{type:"text",text:msg}],details:{error:msg},isError:true};
        }
      },
    };
    tools.push(codeTool);
  } else if (enabledModules.has("anchor_browser")) {
    const browserParams = obj({
      url: opt(
        str({
          description:
            "Live preview URL to inspect (defaults to this run's live preview URL if omitted).",
        }),
      ),
      task: str({ description: "What DOM/CSS/UI/console behavior to inspect." }),
      width: opt(num({description:"Optional viewport width in CSS pixels (320–1920)."})),
    });
    const browserTool: AgentTool<typeof browserParams> = {
      name: "browser_inspect",
      label: "Anchor Browser Inspect",
      description:
        "Open a live URL in remote headless Chromium via Anchor Browser and return a standard DOM and computed CSS snapshot. Optionally choose one viewport width per call.",
      parameters: browserParams,
      async execute(_id, params) {
        const targetUrl = params.url?.trim() || livePreviewUrl;
        if (!targetUrl) {
          return {
            content: [
              {
                type: "text",
                text: "No preview URL provided or available for this task.",
              },
            ],
            details: { error: "missing_url" },
            isError: true,
          };
        }
        try {
          const result = await tracePartnerCall(
            "anchorbrowser.inspect",
            "anchorbrowser",
            () => inspectUrlWithAnchorBrowser({
              url: targetUrl, task: params.task,
              viewportWidth: params.width ?? moduleOptionNumber(harness, "anchor_browser", "viewportWidth"),
              viewportHeight: moduleOptionNumber(harness, "anchor_browser", "viewportHeight"),
            }),
          );
          emit({
            kind: "browser",
            title: `Anchor Browser: ${result.url}`,
            detail: `Returned ${result.summary.length} characters · ${result.summary.slice(0,950)}`,
            toolName: "browser_inspect",
          });
          return {
            content: [{ type: "text", text: result.summary }],
            details: result,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          emit({
            kind: "browser",
            title: "Anchor Browser error",
            detail: msg,
            toolName: "browser_inspect",
          });
          return {
            content: [{ type: "text", text: msg }],
            details: { error: msg },
            isError: true,
          };
        }
      },
    };
    tools.push(browserTool);
  }

  if (enabledModules.has("firecrawl_docs")) {
    const fetchParams = obj({
      url: str({ description: "Documentation URL to scrape as clean Markdown." }),
    });
    const searchParams = obj({
      query: str({ description: "Documentation search query." }),
    });
    const docsFetchTool: AgentTool<typeof fetchParams> = {
      name: "docs_fetch",
      label: "Firecrawl Fetch Docs",
      description:
        "Scrape a live external documentation URL (including JS-rendered pages) into clean Markdown using Firecrawl.",
      parameters: fetchParams,
      async execute(_id, params) {
        try {
          const res = await tracePartnerCall("firecrawl.scrape", "firecrawl", () =>
            fetchDocsWithFirecrawl(params.url, moduleOptionNumber(harness, "firecrawl_docs", "maxChars")),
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
          emit({
            kind: "docs",
            title: "Firecrawl error",
            detail: msg,
            toolName: "docs_fetch",
          });
          return {
            content: [{ type: "text", text: msg }],
            details: { error: msg },
            isError: true,
          };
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
            searchDocsWithFirecrawl(params.query, moduleOptionNumber(harness, "firecrawl_docs", "searchLimit")),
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
          emit({
            kind: "docs",
            title: "Firecrawl search error",
            detail: msg,
            toolName: "docs_search",
          });
          return {
            content: [{ type: "text", text: msg }],
            details: { error: msg },
            isError: true,
          };
        }
      },
    };
    tools.push(docsFetchTool, docsSearchTool);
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
 * Both Harness 1 and Harness 2 execute through this exact same
 * `@earendil-works/pi-agent-core` Agent loop with identical sandbox permissions
 * and budget enforcement.
 */
export async function runPiAgent(options: PiRunOptions): Promise<PiRunResult> {
  const startedAt = Date.now();
  const enabledModules = new Set<ModuleId>(options.harness.enabledModules);
  const memoryNamespace =
    options.memoryNamespace ?? `exp:${options.experimentId}:${options.role}`;

  let modelCalls = 0;
  let dispatchedTurn = 0;
  let toolCalls = 0;
  let goalFollowUpsIssued = 0;
  let inputTokens: number | null = null;
  let outputTokens: number | null = null;
  let cachedTokens: number | null = null;
  let reasoningTokens: number | null = null;
  let estimatedCostUsd: number | null = null;
  let guardedModelSpendUsd = 0;
  let pendingModelEstimateUsd = 0;
  let remotePartnerCalls = 0;
  let finalResponse = "";
  let stoppedReason: PiRunResult["stoppedReason"] = "completed";
  let errorMessage: string | undefined;

  const flags: HarnessRuntimeFlags = {
    planRecorded: false,
    goalVerified: false,
    goalSummary: "",
  };
  const readFiles = new Set<string>();

  const providerSecrets: ProviderKeys = options.harness.model.provider === "openai" || options.harness.model.provider === "google"
    ? { [options.harness.model.provider]: options.providerKey } : {};
  const sanitize = (text: string) => redactRequestKeys(text, providerSecrets);
  const safeEmit = (payload: PiRunEventPayload) => {
    void Promise.resolve(options.onEvent({
      ...payload, title: sanitize(payload.title), detail: sanitize(payload.detail),
      ...(payload.payloadJson === undefined ? {} : { payloadJson: sanitize(payload.payloadJson) }),
    })).catch(() => {});
  };

  const emitContext = (data: ContextTelemetry, title: string, detail: string) => {
    safeEmit({ kind: "lifecycle", title, detail, payloadJson: JSON.stringify(data) });
  };

  // Browser tools consume the persisted live workspace snapshot, not the VM's
  // filesystem directly. Serialize pending snapshot publishing and wait before
  // a browser call, otherwise a just-edited UI can be inspected at stale source.
  let previewSync = Promise.resolve();
  const safeFileChanged = (relPath: string) => {
    if (!options.onFileChanged) return;
    if (enabledModules.has("anchor_browser")) {
      previewSync = previewSync.then(()=>options.onFileChanged!(relPath)).catch(()=>{});
      return previewSync;
    }
    void Promise.resolve(options.onFileChanged(relPath)).catch(() => {});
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
      void Promise.resolve(options.onMetricsUpdate(snapshotMetrics())).catch(
        () => {},
      );
    }
  };

  const { model, streamFn } =
    options.testOverride ?? resolveModelAndStream(options.harness, options.providerKey);

  const runStart = Date.now();
  const budgetedStream: StreamFn = (requestModel, context, streamOptions) => {
    // Estimate conservatively *before* dispatch, counting bytes rather than
    // assuming a characters-per-token average. Account for cache-write rates
    // and enforce actual reported usage between turns. Provider billing can
    // still differ from estimates; display this as a model-only estimate.
    const remaining = options.harness.budgets.maxCostUsd - guardedModelSpendUsd;
    const cost = requestModel.cost;
    const inputRate = Math.max(cost.input, cost.cacheWrite ?? 0, cost.cacheRead ?? 0);
    const outputRate = cost.output;
    const requested = Math.min(options.harness.model.maxTokens, requestModel.maxTokens);
    const estimatedInputTokens = Buffer.byteLength(JSON.stringify(context.messages), "utf8") + 1024;
    const estimate = (estimatedInputTokens * inputRate + requested * outputRate) / 1e6;
    if (modelCalls >= options.harness.budgets.maxTurns ||
        remaining <= 0 || !Number.isFinite(estimate) || estimate > remaining ||
        (!options.testOverride && (inputRate <= 0 || outputRate <= 0))) {
      stoppedReason = "budget_exceeded";
      throw new Error("Estimated model cost/turn budget reached before dispatch.");
    }
    if (options.signal?.aborted) {
      stoppedReason = "aborted";
      throw new Error("Experiment cancelled.");
    }
    // Reserve before dispatch; only reconcile when the provider reports usage.
    guardedModelSpendUsd += estimate;
    pendingModelEstimateUsd = estimate;
    dispatchedTurn += 1;
    const contextBytes = measureContext(context);
    emitContext(
      { type: "context.v1.request", turn: dispatchedTurn, bytes: contextBytes, messages: context.messages.length },
      `Context request · turn ${dispatchedTurn}`,
      `${totalContextBytes(contextBytes).toLocaleString()} local serialized bytes · ${context.messages.length} messages`,
    );
    return streamFn(requestModel, context, {
      ...streamOptions,
      ...(options.providerKey ? { apiKey: options.providerKey } : {}),
      maxTokens: requested,
      temperature: options.harness.model.temperature,
      maxRetries: 0,
      timeoutMs: Math.max(1000, Math.min(60_000, options.harness.budgets.timeoutMs - (Date.now() - runStart))),
    });
  };

  const tools: AgentTool<any, any>[] = [
    ...buildCoreTools(options.sandbox, safeEmit, readFiles, safeFileChanged),
    ...buildOptionalModuleTools({
      harness: options.harness,
      enabledModules,
      sandbox: options.sandbox,
      livePreviewUrl: options.livePreviewUrl,
      memoryNamespace,
      flags,
      readFiles,
      onFileChanged: safeFileChanged,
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
    ? async (messages: AgentMessage[]): Promise<AgentMessage[]> => {
        const compacted = compactMessagesSafely(
          messages,
          moduleOptionNumber(options.harness, "context_compaction", "keepRecentTurns"),
          moduleOptionNumber(options.harness, "context_compaction", "maxToolResultChars"),
        );
        emitContext({
          type: "context.v1.compaction", turn: dispatchedTurn + 1,
          beforeBytes: serializedBytes(messages),
          afterBytes: serializedBytes(compacted),
          beforeMessages: messages.length, afterMessages: compacted.length,
        }, `Context compaction · turn ${dispatchedTurn + 1}`, "Measured local transcript before and after compaction.");
        return compacted;
      }
    : undefined;

  const agent = new Agent({
    initialState: {
      systemPrompt: buildEffectiveSystemPrompt(
        options.harness,
        options.livePreviewUrl,
      ),
      model,
      thinkingLevel: options.harness.model.thinkingLevel ?? "off",
      tools,
    },
    streamFn: budgetedStream,
    toolExecution,
    transformContext: compactContext,
    beforeToolCall: async ({ toolCall, args }) => {
      if (toolCalls >= maxToolCalls || guardedModelSpendUsd >= options.harness.budgets.maxCostUsd) {
        stoppedReason = "budget_exceeded";
        return {
          block: true,
          reason: `Tool call budget reached (${maxToolCalls}). Stop and summarize your work.`,
          terminate: true,
        };
      }

      if (toolCall.name === "browser_inspect" || toolCall.name === "browser_code") await previewSync;
      const paidTool = ["browser_inspect", "browser_code", "docs_fetch", "docs_search", "memory_save", "memory_search"].includes(toolCall.name);
      if (paidTool && remotePartnerCalls >= 15) {
        return { block: true, reason: "This lane's remote partner call limit (15) has been reached; continue without paid partner tools." };
      }

      // Plan Mode enforcement: require `plan` before modifying files
      if (
        enabledModules.has("plan_mode") &&
        !flags.planRecorded &&
        (toolCall.name === "write" ||
          toolCall.name === "edit" ||
          toolCall.name === "batch_edit")
      ) {
        safeEmit({
          kind: "thought",
          title: `Plan Mode blocked ${toolCall.name}`,
          detail: "Agent attempted to edit before recording a structured plan.",
          toolName: "plan",
        });
        return {
          block: true,
          reason:
            "Plan Mode active: call the `plan` tool with your diagnosis, target files, and verification steps before modifying files.",
        };
      }

      // Read-Before-Edit guard
      if (enabledModules.has("read_before_edit") && toolCall.name === "edit") {
        const target =
          args && typeof args === "object" && "path" in args
            ? String((args as { path: unknown }).path).replace(/^\.\//, "")
            : "";
        if (target && !readFiles.has(target)) {
          return {
            block: true,
            reason: `Read-Before-Edit Guard: call \`read\` on "${target}" before calling \`edit\` on it.`,
          };
        }
      }

      if (paidTool) remotePartnerCalls += 1;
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
    finishTurn: async (turn) => {
      if (modelCalls >= maxTurns || guardedModelSpendUsd >= options.harness.budgets.maxCostUsd) {
        stoppedReason = "budget_exceeded";
        return { action: "end" };
      }
      if (
        enabledModules.has("goal_mode") &&
        turn.toolResults.length === 0 &&
        !flags.goalVerified &&
        goalFollowUpsIssued < moduleOptionNumber(options.harness, "goal_mode", "maxFollowUps") &&
        modelCalls < maxTurns - 1 &&
        toolCalls < maxToolCalls - 2
      ) {
        goalFollowUpsIssued += 1;
        safeEmit({
          kind: "lifecycle",
          title: `/goal Mode persistence nudge #${goalFollowUpsIssued}`,
          detail:
            "Agent attempted to stop before marking goal_checkpoint verified_complete; injecting verification continuation.",
        });
        agent.followUp({
          role: "user",
          content:
            "[/goal Mode] Do not finish yet — you have not called `goal_checkpoint` with `status: 'verified_complete'`. Double-check every requirement (edge cases, CSS/UI rules, external spec details, or memory conventions), run a thorough verification test, and then call `goal_checkpoint(status='verified_complete', ...)`.",
          timestamp: Date.now(),
        });
        return { action: "continue" };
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
      // A synthetic assistant error may be emitted before a request is
      // dispatched. Do not attach that error's usage to a previous turn.
      if (dispatchedTurn === modelCalls && dispatchedTurn > 0) {
        emitContext(providerUsage(dispatchedTurn, event.message.stopReason === "error" || event.message.stopReason === "aborted" ? undefined : usage),
          `Context usage · turn ${dispatchedTurn}`, "Provider-reported token counts where available.");
      }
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
        if (typeof usage.reasoning === "number") reasoningTokens = (reasoningTokens ?? 0) + usage.reasoning;
        if (usage.cost && Number.isFinite(usage.cost.total) && usage.cost.total >= 0) {
          guardedModelSpendUsd = Math.max(0, guardedModelSpendUsd - pendingModelEstimateUsd) + usage.cost.total;
          pendingModelEstimateUsd = 0;
          estimatedCostUsd = Number(
            ((estimatedCostUsd ?? 0) + usage.cost.total).toFixed(6),
          );
        }
      }
      // Usage may be absent on errors; keep the reservation in the guarded
      // total, not in displayed billed/estimated usage.
      pendingModelEstimateUsd = 0;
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
      if (event.message.stopReason === "error" && stoppedReason !== "budget_exceeded" && stoppedReason !== "aborted") {
        stoppedReason = "error";
        errorMessage = sanitize(event.message.errorMessage ?? "Model returned an error.");
      }
    }
  });

  try {
    safeEmit({
      kind: "lifecycle",
      title: `Pi agent started (${toolExecution}, ${tools.length} tools)`,
      detail: `Model: ${options.harness.model.provider}/${options.harness.model.modelId} (thinking: ${options.harness.model.thinkingLevel ?? "off"}) | Modules: ${options.harness.enabledModules.join(", ") || "baseline only"}`,
    });

    if (options.signal?.aborted) {
      stoppedReason = "aborted";
    } else {
      await agent.prompt(options.taskInstructions);
    }
  } catch (err) {
    const reason = stoppedReason as PiRunResult["stoppedReason"];
    if (reason !== "aborted" && reason !== "budget_exceeded") {
      stoppedReason = "error";
      errorMessage = sanitize(err instanceof Error ? err.message : String(err));
      captureRedactedError(options.providerKey ? new Error(errorMessage) : err, {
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
    metrics: snapshotMetrics(),
    finalResponse: sanitize(finalResponse),
    stoppedReason,
    errorMessage: errorMessage === undefined ? undefined : sanitize(errorMessage),
  };
}
