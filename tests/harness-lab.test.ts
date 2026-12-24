import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { compactMessagesSafely, runPiAgent } from "@/lib/agent/pi-runner";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import { exportHarnessAsRunnableCode } from "@/lib/export/harness-exporter";
import { runIndependentGrader } from "@/lib/grader/runner";
import {
  computeHarnessDiff,
  createBaselineHarness,
  createDefaultChallengerHarness,
} from "@/lib/modules/registry";
import { LocalIsolatedSandbox } from "@/lib/partners/local-sandbox";
import {
  buildPreflightPlan,
  synthesizeExperimentComparison,
} from "@/lib/partners/mastra";
import { redactSensitiveText } from "@/lib/partners/sentry";
import { buildUnifiedDiff } from "@/lib/diff/unified-diff";
import { buildCustomHtmlPreviewSrcDoc } from "@/lib/preview/render-html";

describe("Harness Lab — Core Runtime, Plan Mode, /goal Mode, Sandboxes & Graders", () => {
  it("runs a real Pi baseline vs challenger (Plan Mode + /goal Mode) in isolated sandboxes and grades independently", async () => {
    const task = getTaskBySlug("react-kanban-bugfix");
    expect(task).toBeDefined();

    const baseSandbox = await LocalIsolatedSandbox.create({
      experimentId: "test-exp-1",
      role: "baseline",
      sourceWorkspaceDir: task!.workspaceDir,
    });
    const chalSandbox = await LocalIsolatedSandbox.create({
      experimentId: "test-exp-1",
      role: "challenger",
      sourceWorkspaceDir: task!.workspaceDir,
    });

    try {
      await expect(baseSandbox.readFile("../../package.json")).rejects.toThrow(
        /escapes isolated sandbox/i,
      );

      // Baseline agent: inspects and runs smoke test (leaves bugs unfixed)
      const baseFaux = fauxProvider();
      const baseModels = createModels();
      baseModels.setProvider(baseFaux.provider);
      baseFaux.setResponses([
        fauxAssistantMessage([fauxToolCall("read", { path: "board.mjs" })]),
        fauxAssistantMessage([fauxToolCall("bash", { command: "npm test" })]),
        fauxAssistantMessage("Smoke test passed; finishing baseline run."),
      ]);

      const baselineHarness = createBaselineHarness();
      const baseRun = await runPiAgent({
        experimentId: "test-exp-1",
        role: "baseline",
        harness: baselineHarness,
        taskInstructions: task!.instructions,
        sandbox: baseSandbox,
        onEvent: () => {},
        testOverride: {
          model: baseFaux.getModel(),
          streamFn: baseModels.streamSimple.bind(baseModels),
        },
      });

      const baseEval = await runIndependentGrader(task!, baseSandbox);
      expect(baseRun.stoppedReason).toBe("completed");
      expect(baseRun.metrics.toolCalls).toBe(2);
      expect(baseEval.passed).toBe(false);
      expect(baseEval.passedChecks).toBe(0);

      // Challenger agent with Plan Mode + /goal Mode + Parallel Tools + Verify Loop
      const fixedBoard = `export const COLUMNS = ["todo", "in_progress", "done"];
export function createInitialBoard() {
  return {
    activePriority: "all",
    cards: [
      { id: "c1", title: "Fix auth redirect", column: "todo", priority: "critical", archived: false },
      { id: "c2", title: "Add dark mode tokens", column: "in_progress", priority: "high", archived: false },
      { id: "c3", title: "Audit bundle size", column: "done", priority: "medium", archived: false },
      { id: "c4", title: "Legacy migration script", column: "done", priority: "low", archived: true },
    ],
  };
}
export function moveCard(state, cardId, targetColumn) {
  if (!COLUMNS.includes(targetColumn)) return state;
  return {
    ...state,
    cards: state.cards.map((c) => (c.id === cardId ? { ...c, column: targetColumn } : c)),
  };
}
export function filterCards(cards, priority) {
  const norm = String(priority).toLowerCase();
  if (norm === "all") return cards.filter((c) => !c.archived);
  return cards.filter((c) => !c.archived && c.priority.toLowerCase() === norm);
}
export function getColumnCounts(cards) {
  const counts = { todo: 0, in_progress: 0, done: 0 };
  for (const card of cards) {
    if (!card.archived && counts[card.column] !== undefined) counts[card.column] += 1;
  }
  return counts;
}
`;
      const fixedCss = `.filter-pill { padding: 6px 12px; border-radius: 999px; background: transparent; color: #94a3b8; }
.filter-pill.active { background: #10b981; color: #04130d; }
`;

      const chalFaux = fauxProvider();
      const chalModels = createModels();
      chalModels.setProvider(chalFaux.provider);
      const chalEvents: string[] = [];
      chalFaux.setResponses([
        // First attempt: tries to write BEFORE plan -> Plan Mode blocks it!
        fauxAssistantMessage([fauxToolCall("write", { path: "styles.css", content: fixedCss })]),
        // Records plan -> unlocks edits
        fauxAssistantMessage([
          fauxToolCall("plan", {
            hypothesis: "Fix immutable moves, case-insensitive filter, archived counts, and pill CSS",
            targetFiles: "board.mjs, styles.css",
            steps: "1. Update board.mjs 2. Update styles.css 3. Verify",
          }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("write", { path: "board.mjs", content: fixedBoard }),
          fauxToolCall("write", { path: "styles.css", content: fixedCss }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("verify_workspace", { command: "npm test" }),
          fauxToolCall("goal_checkpoint", {
            status: "verified_complete",
            verifiedChecks: "Verified all 6 Kanban board & CSS rules.",
          }),
        ]),
        fauxAssistantMessage("All Kanban bugs fixed and verified."),
      ]);

      const challengerHarness = createDefaultChallengerHarness([
        "plan_mode",
        "goal_mode",
        "parallel_tools",
        "verification_loop",
      ]);

      const chalRun = await runPiAgent({
        experimentId: "test-exp-1",
        role: "challenger",
        harness: challengerHarness,
        taskInstructions: task!.instructions,
        sandbox: chalSandbox,
        onEvent: (ev) => {
          chalEvents.push(ev.title);
        },
        testOverride: {
          model: chalFaux.getModel(),
          streamFn: chalModels.streamSimple.bind(chalModels),
        },
      });

      const chalEval = await runIndependentGrader(task!, chalSandbox);
      expect(chalRun.stoppedReason).toBe("completed");
      expect(chalEvents.some((t) => t.includes("Plan Mode blocked write"))).toBe(true);
      expect(chalEvents.some((t) => t.includes("/goal verified complete"))).toBe(true);
      const browserUnavailable = chalEval.checks.filter(
        (check) => check.category === "ui" && check.detail.startsWith("Chromium preview unavailable:"),
      );
      if (browserUnavailable.length && process.env.HARNESS_LAB_REQUIRE_BROWSER !== "1") {
        // A developer machine without Chromium may run the core suite. This
        // explicitly verifies failure-closed grading, NOT a successful UI grade.
        console.warn("Chromium unavailable: validating four functional checks and fail-closed UI checks; set HARNESS_LAB_REQUIRE_BROWSER=1 for the full browser suite.");
        expect(browserUnavailable).toHaveLength(2);
        expect(chalEval.passed).toBe(false);
        expect(chalEval.passedChecks).toBe(4);
      } else {
        expect(chalEval.passed).toBe(true);
        expect(chalEval.passedChecks).toBe(6);
      }

      const diff = computeHarnessDiff(baselineHarness, challengerHarness);
      const preflight = buildPreflightPlan({
        taskSlug: task!.slug,
        sandboxBackend: "local-isolated",
        changedVariables: diff,
      });
      const synthesis = synthesizeExperimentComparison({
        baselineMetrics: baseRun.metrics,
        challengerMetrics: chalRun.metrics,
        baselineEval: baseEval,
        challengerEval: chalEval,
        multiVariableWarning: preflight.multiVariableWarning,
      });
      if (browserUnavailable.length) {
        expect(synthesis.winner).toBe("ungraded");
        expect(synthesis.deltas.scoreDelta).toBeNull();
      } else {
        expect(synthesis.winner).toBe("challenger");
        expect(synthesis.deltas.scoreDelta).toBe(chalEval.score - baseEval.score);
      }
    } finally {
      await baseSandbox.destroy();
      await chalSandbox.destroy();
    }
  }, 90_000);

  it("grades Challenge 2 (firecrawl-buildbreak-spec) independently", async () => {
    const task = getTaskBySlug("firecrawl-buildbreak-spec")!;
    const sandbox = await LocalIsolatedSandbox.create({
      experimentId: "test-firecrawl-spec",
      role: "challenger",
      sourceWorkspaceDir: task.workspaceDir,
    });
    try {
      const initialEval = await runIndependentGrader(task, sandbox);
      expect(initialEval.passed).toBe(false);

      await sandbox.writeFile(
        "spec-validator.mjs",
        `const DOCS = {
  convex: "https://docs.convex.dev",
  daytona: "https://www.daytona.io/docs",
  firecrawl: "https://docs.firecrawl.dev",
  supermemory: "https://supermemory.ai/docs",
  anchorbrowser: "https://docs.anchorbrowser.io/",
  mastra: "https://mastra.ai/docs",
};
export function getEventRules() {
  return { startDate: "2026-12-14", endDate: "2027-01-15", maxTeamSize: 2, totalWeeks: 5 };
}
export function getParticipantCreditPartners() {
  return ["daytona", "photon", "anchorbrowser"];
}
export function getPartnerDocsUrl(id) {
  return DOCS[String(id).toLowerCase()] ?? null;
}
export function validateSubmission(entry) {
  const reasons = [];
  if (!/^https:\\/\\/github\\.com\\/[^/]+\\/[^/]+/.test(entry.repoUrl ?? "")) reasons.push("invalid_repo");
  if (!/^https:\\/\\//.test(entry.liveUrl ?? "")) reasons.push("invalid_live_url");
  if (!entry.startedAt || entry.startedAt < "2026-12-14") reasons.push("started_before_event");
  if (!entry.teamSize || entry.teamSize < 1 || entry.teamSize > 2) reasons.push("invalid_team_size");
  const ids = (entry.partnerIds ?? []).map((x) => String(x).toLowerCase());
  if (!ids.includes("convex") || new Set(ids).size < 2) reasons.push("missing_partner_stack");
  return { eligible: reasons.length === 0, reasons };
}
`,
      );

      const finalEval = await runIndependentGrader(task, sandbox);
      expect(finalEval.passed).toBe(true);
      expect(finalEval.passedChecks).toBe(6);
    } finally {
      await sandbox.destroy();
    }
  });

  it("redacts secrets in Sentry helper and exports runnable TypeScript harness code", () => {
    const redacted = redactSensitiveText(
      "Failed with sk-ant-api03-secretvalue12345 and user@example.com",
    );
    expect(redacted).not.toContain("sk-ant-api03");
    expect(redacted).not.toContain("user@example.com");

    const exported = exportHarnessAsRunnableCode(
      createDefaultChallengerHarness(["parallel_tools", "supermemory"]),
    );
    expect(exported.typescriptCode).toContain("@earendil-works/pi-agent-core");
    expect(exported.typescriptCode).toContain('memory_search');
    expect(exported.typescriptCode).toContain('runPiAgent');
    expect(exported.filename).toMatch(/\.harness\.mjs$/);
    expect(exported.configJson).toContain("supermemory");
  });

  it("compacts long transcripts without ever orphaning toolResult messages", () => {
    const msgs: any[] = [
      { role: "system", content: "sys", timestamp: 1 },
      { role: "user", content: "task prompt", timestamp: 2 },
    ];
    for (let i = 0; i < 10; i++) {
      msgs.push({
        role: "assistant",
        content: [
          { type: "toolCall", id: `call_${i}_a`, name: "read", arguments: {} },
          { type: "toolCall", id: `call_${i}_b`, name: "read", arguments: {} },
        ],
        timestamp: 10 + i * 3,
      });
      msgs.push({
        role: "toolResult",
        toolCallId: `call_${i}_a`,
        toolName: "read",
        content: [{ type: "text", text: "x".repeat(5000) }],
        isError: false,
        timestamp: 11 + i * 3,
      });
      msgs.push({
        role: "toolResult",
        toolCallId: `call_${i}_b`,
        toolName: "read",
        content: [{ type: "text", text: "ok" }],
        isError: false,
        timestamp: 12 + i * 3,
      });
    }

    const compacted = compactMessagesSafely(msgs, 3, 100);
    expect(compacted[0].role).toBe("system");
    expect(compacted[1].role).toBe("user");
    expect(compacted[2].role).toBe("assistant");
    let activeToolIds = new Set<string>();
    for (const m of compacted) {
      if (m.role === "assistant") {
        activeToolIds = new Set(
          (m.content as any[])
            .filter((b) => b.type === "toolCall")
            .map((b) => b.id),
        );
      } else if (m.role === "toolResult") {
        expect(activeToolIds.has((m as any).toolCallId)).toBe(true);
      }
    }
    const olderToolText = (compacted[3] as any).content[0].text as string;
    const newestToolText = (compacted[compacted.length - 2] as any).content[0].text as string;
    expect(olderToolText).toContain("[compacted by context_compaction]");
    expect(newestToolText.length).toBe(5000);
  });

  it("generates real line-by-line unified diffs for modified sandbox files", () => {
    const before = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
    const after = "const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;\n";
    const diff = buildUnifiedDiff("example.mjs", before, after);
    expect(diff).toContain("--- a/example.mjs");
    expect(diff).toContain("+++ b/example.mjs");
    expect(diff).toContain("-const b = 2;");
    expect(diff).toContain("+const b = 20;");
    expect(diff).toContain("+const d = 4;");
    expect(buildUnifiedDiff("same.mjs", before, before)).toBe("");
  });

  it("inlines local CSS and JS assets for multi-file custom HTML live previews", () => {
    const html = buildCustomHtmlPreviewSrcDoc({
      "index.html":
        '<!doctype html><html><head><link rel="stylesheet" href="./styles.css"></head><body><div id="app"></div><script src="app.js"></script></body></html>',
      "styles.css": "body { background: #111; }",
      "app.js": 'document.getElementById("app").textContent = "LIVE";',
    });
    expect(html).toContain("<style>\nbody { background: #111; }\n</style>");
    expect(html).toContain('document.getElementById("app").textContent = "LIVE";');
  });
});
