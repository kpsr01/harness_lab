import type { HarnessConfig } from "@/lib/types/harness";

export interface HarnessExportBundle {
  configJson: string;
  typescriptCode: string;
  filename: string;
}

export function exportHarnessAsRunnableCode(
  harness: HarnessConfig,
): HarnessExportBundle {
  const configJson = JSON.stringify(harness, null, 2);
  const enabledList = JSON.stringify(harness.enabledModules);
  const toolMode = harness.enabledModules.includes("parallel_tools")
    ? "parallel"
    : harness.toolExecutionMode;

  const providerImport =
    harness.model.provider === "openai"
      ? `import { openaiProvider as createProvider } from "@earendil-works/pi-ai/providers/openai";`
      : harness.model.provider === "google"
        ? `import { googleProvider as createProvider } from "@earendil-works/pi-ai/providers/google";`
        : `import { anthropicProvider as createProvider } from "@earendil-works/pi-ai/providers/anthropic";`;

  const typescriptCode = `/**
 * Exported from Harness Lab
 * Harness: ${harness.name} (v${harness.version})
 * Modules: ${harness.enabledModules.join(", ") || "baseline (4 core tools only)"}
 *
 * Run with:
 *   npm install @earendil-works/pi-agent-core @earendil-works/pi-ai @earendil-works/pi-schema
 *   npx tsx ${harness.slug}.harness.ts "Fix the failing tests in this repo"
 */
import { Agent } from "@earendil-works/pi-agent-core";
import { createModels } from "@earendil-works/pi-ai";
${providerImport}
import { obj, str } from "@earendil-works/pi-schema";
import { execSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";

export const HARNESS_CONFIG = ${configJson} as const;

const WORKSPACE = process.cwd();
const ENABLED_MODULES = new Set<string>(${enabledList});

function safePath(rel: string): string {
  const resolved = path.resolve(WORKSPACE, rel);
  if (!resolved.startsWith(WORKSPACE)) throw new Error("Path escapes workspace");
  return resolved;
}

const coreTools = [
  {
    name: "read",
    label: "Read File",
    description: "Read a workspace file.",
    parameters: obj({ path: str() }),
    async execute(_id: string, params: { path: string }) {
      const text = await fs.readFile(safePath(params.path), "utf8");
      return { content: [{ type: "text" as const, text }], details: { path: params.path } };
    },
  },
  {
    name: "write",
    label: "Write File",
    description: "Write a workspace file.",
    parameters: obj({ path: str(), content: str() }),
    async execute(_id: string, params: { path: string; content: string }) {
      await fs.writeFile(safePath(params.path), params.content, "utf8");
      return { content: [{ type: "text" as const, text: \`Wrote \${params.path}\` }], details: {} };
    },
  },
  {
    name: "edit",
    label: "Edit File",
    description: "Replace exact text in a workspace file.",
    parameters: obj({ path: str(), oldText: str(), newText: str() }),
    async execute(_id: string, params: { path: string; oldText: string; newText: string }) {
      const p = safePath(params.path);
      const curr = await fs.readFile(p, "utf8");
      if (!curr.includes(params.oldText)) throw new Error("Snippet not found");
      await fs.writeFile(p, curr.replace(params.oldText, params.newText), "utf8");
      return { content: [{ type: "text" as const, text: \`Edited \${params.path}\` }], details: {} };
    },
  },
  {
    name: "bash",
    label: "Bash",
    description: "Execute a shell command in the workspace.",
    parameters: obj({ command: str() }),
    async execute(_id: string, params: { command: string }) {
      const out = execSync(params.command, { cwd: WORKSPACE, encoding: "utf8", timeout: 25_000 });
      return { content: [{ type: "text" as const, text: out }], details: {} };
    },
  },
];

export async function runExportedHarness(taskPrompt: string) {
  const models = createModels();
  models.setProvider(createProvider());
  const model = models.getModel("${harness.model.provider}", "${harness.model.modelId}");
  if (!model) throw new Error("Configured model not found");

  const agent = new Agent({
    initialState: {
      systemPrompt: HARNESS_CONFIG.systemPrompt,
      model,
      tools: coreTools,
    },
    streamFn: models.streamSimple.bind(models),
    toolExecution: "${toolMode}",
  });

  agent.subscribe((event) => {
    if (event.type === "tool_execution_start") {
      console.log(\`[tool] \${event.toolName}\`);
    }
  });

  console.log("Running exported harness with modules:", [...ENABLED_MODULES]);
  await agent.prompt(taskPrompt);
}

if (process.argv[2]) {
  void runExportedHarness(process.argv.slice(2).join(" "));
}
`;

  return {
    configJson,
    typescriptCode,
    filename: `${harness.slug}.harness.ts`,
  };
}
