import { buildSync } from "esbuild";
import path from "node:path";
import type { HarnessConfig } from "@/lib/types/harness";
import { validateExportConfig } from "./validate-export";

export interface HarnessExportBundle {
  configJson: string;
  typescriptCode: string;
  filename: string;
}

let cachedKernel: string | undefined;
function getRuntimeKernel(): string {
  return cachedKernel ??= buildSync({
    absWorkingDir: process.cwd(),
    stdin: {
      contents: 'export { runExportedHarness } from "@/lib/export/run-exported-harness";',
      resolveDir: process.cwd(),
      loader: "ts",
    },
    alias: { "@": path.join(process.cwd(), "src") },
    platform: "node",
    target: "node22",
    bundle: true,
    packages: "external",
    format: "esm",
    write: false,
    charset: "utf8",
  }).outputFiles[0].text;
}

/**
 * Export a portable copy of the *current* real Pi runtime + exact saved config.
 * The kernel is built once per server instance, with no untrusted source
 * interpolation during compilation; package dependencies remain external.
 */
export function exportHarnessAsRunnableCode(input: HarnessConfig | unknown): HarnessExportBundle {
  const harness = validateExportConfig(input);
  const slug = harness.slug;
  const configJson = JSON.stringify(harness, null, 2);
  const runtimeRevision = process.env.VERCEL_GIT_COMMIT_SHA;
  const revision = runtimeRevision && /^[a-f0-9]{40}$/i.test(runtimeRevision)
    ? runtimeRevision : "local build (revision unavailable)";
  const code = `// Harness Lab — portable runnable harness (actual current runtime, JavaScript ESM).
// Runtime revision: ${revision}. Historical runs may have used an older runtime version.
// Install in a separate empty runner directory (Node 22+):
// npm install @earendil-works/pi-agent-core@1.11.0 @earendil-works/pi-ai@1.11.0 @earendil-works/pi-schema@1.11.0 @daytonaio/sdk@0.244.0 @mendable/firecrawl-js@4.61.0 supermemory@5.1.7 anchorbrowser@1.0.0 @sentry/nextjs@11.29.0
// Configure DAYTONA_API_KEY and the selected provider's API key as environment variables.
// Enable partner modules by configuring their required API keys.
// node ${slug}.harness.mjs /path/to/trusted-workspace "Implement the task" /path/to/new-output-directory
// Optional HARNESS_LAB_PREVIEW_URL for browser-assisted tasks (must be a real accessible preview).
// The CLI does not reproduce the hosted Lab preview updater; provide your own accessible preview if needed.
// Source is copied into a disposable Daytona sandbox; results are exported to a new directory.
// Review your workspace for secrets before running. No configured credentials embedded.
// Cost cap is an estimate of model cost only and does not cap paid partner or sandbox charges.
// The exported CLI does not include Convex orchestration or independent benchmark grading.
${getRuntimeKernel()}
const HARNESS_CONFIG = ${configJson};
await runExportedHarness(HARNESS_CONFIG, process.argv.slice(2));
`;
  return { configJson, typescriptCode: code, filename: `${slug}.harness.mjs` };
}
