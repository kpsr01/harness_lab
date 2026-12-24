import {describe, expect, it} from "vitest";
import {execFileSync} from "node:child_process";
import {mkdtempSync, rmSync, writeFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {exportHarnessAsRunnableCode} from "@/lib/export/harness-exporter";
import {createDefaultChallengerHarness} from "@/lib/modules/registry";

describe("Portable harness export", () => {
  it("rejects credentials and unsupported historical modules rather than shipping them", () => {
    const config = createDefaultChallengerHarness(["parallel_tools"]);
    config.systemPrompt = "Secret: sk-ant-api03-do-not-export-this";
    expect(() => exportHarnessAsRunnableCode(config)).toThrow(/suspected credential/i);
    config.systemPrompt = "Implement the task.";
    config.enabledModules = ["retired_tool" as typeof config.enabledModules[number]];
    expect(() => exportHarnessAsRunnableCode(config)).toThrow(/retired or unsupported/i);
  });

  it("bundles the actual runnable Pi kernel and selected configuration", () => {
    const harness = createDefaultChallengerHarness(["parallel_tools", "goal_mode", "supermemory", "firecrawl_docs", "anchor_browser"]);
    const exported = exportHarnessAsRunnableCode(harness);
    expect(exported.filename).toMatch(/\.harness\.mjs$/);
    expect(JSON.parse(exported.configJson)).toEqual(harness);
    for (const name of ["runPiAgent", "memory_search", "docs_fetch", "browser_inspect", "goal_checkpoint", "DaytonaSandboxSession"]) {
      expect(exported.typescriptCode).toContain(name);
    }
    expect(exported.typescriptCode).not.toContain('from "@/');
    const dir = mkdtempSync(path.join(os.tmpdir(), "harness-test-export-"));
    try {
      const filename = path.join(dir, exported.filename);
      writeFileSync(filename, exported.typescriptCode);
      execFileSync(process.execPath, ["--check", filename]);
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  });
});
