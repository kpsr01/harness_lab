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

describe("Harness Lab — Core Runtime, Sandboxes, Graders & Adapters", () => {
  it("runs a real Pi baseline vs challenger experiment in isolated sandboxes and grades independently", async () => {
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
      // Verify sandbox path containment blocks traversal
      await expect(baseSandbox.readFile("../../package.json")).rejects.toThrow(
        /escapes isolated sandbox/i,
      );

      // Baseline agent (fauxProvider for deterministic test): only inspects and runs smoke test (leaves bugs unfixed)
      const baseFaux = fauxProvider();
      const baseModels = createModels();
      baseModels.setProvider(baseFaux.provider);
      baseFaux.setResponses([
        fauxAssistantMessage([fauxToolCall("read", { path: "board.mjs" })]),
        fauxAssistantMessage([fauxToolCall("bash", { command: "npm test" })]),
        fauxAssistantMessage("Smoke test passed; finishing baseline run."),
      ]);

      const baselineHarness = createBaselineHarness();
      const baseEvents: string[] = [];
      const baseRun = await runPiAgent({
        experimentId: "test-exp-1",
        role: "baseline",
        harness: baselineHarness,
        taskInstructions: task!.instructions,
        sandbox: baseSandbox,
        onEvent: (ev) => {
          baseEvents.push(ev.kind);
        },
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

      // Challenger agent: uses plan + writes fixed board.mjs & styles.css + runs verify_workspace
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
.filter-pill.active { background: #0ea5e9; color: #020617; }
`;

      const chalFaux = fauxProvider();
      const chalModels = createModels();
      chalModels.setProvider(chalFaux.provider);
      chalFaux.setResponses([
        fauxAssistantMessage([
          fauxToolCall("plan", {
            hypothesis: "Fix immutable moves, case-insensitive filter, archived counts, and pill CSS",
            steps: "1. Update board.mjs 2. Update styles.css 3. Run verify_workspace",
          }),
        ]),
        fauxAssistantMessage([
          fauxToolCall("write", { path: "board.mjs", content: fixedBoard }),
          fauxToolCall("write", { path: "styles.css", content: fixedCss }),
        ]),
        fauxAssistantMessage([fauxToolCall("verify_workspace", { command: "npm test" })]),
        fauxAssistantMessage("All Kanban bugs fixed and verified."),
      ]);

      const challengerHarness = createDefaultChallengerHarness([
        "parallel_tools",
        "planning_scratchpad",
        "verification_loop",
      ]);

      const chalRun = await runPiAgent({
        experimentId: "test-exp-1",
        role: "challenger",
        harness: challengerHarness,
        taskInstructions: task!.instructions,
        sandbox: chalSandbox,
        onEvent: () => {},
        testOverride: {
          model: chalFaux.getModel(),
          streamFn: chalModels.streamSimple.bind(chalModels),
        },
      });

      const chalEval = await runIndependentGrader(task!, chalSandbox);
      expect(chalRun.stoppedReason).toBe("completed");
      expect(chalEval.passed).toBe(true);
      expect(chalEval.passedChecks).toBe(6);
      expect(chalEval.totalChecks).toBe(6);

      // Verify Mastra orchestrator comparison synthesis
      const diff = computeHarnessDiff(baselineHarness, challengerHarness);
      const preflight = buildPreflightPlan({
        taskSlug: task!.slug,
        sandboxBackend: "local-isolated",
        changedVariables: diff,
      });
      expect(preflight.multiVariableWarning).toBe(true);

      const synthesis = synthesizeExperimentComparison({
        baselineMetrics: baseRun.metrics,
        challengerMetrics: chalRun.metrics,
        baselineEval: baseEval,
        challengerEval: chalEval,
        multiVariableWarning: preflight.multiVariableWarning,
      });
      expect(synthesis.winner).toBe("challenger");
      expect(synthesis.deltas.scoreDelta).toBe(1);
    } finally {
      await baseSandbox.destroy();
      await chalSandbox.destroy();
    }
  });

  it("grades Challenge 2 (webhook-verifier-docs) independently", async () => {
    const task = getTaskBySlug("webhook-verifier-docs")!;
    const sandbox = await LocalIsolatedSandbox.create({
      experimentId: "test-webhook",
      role: "challenger",
      sourceWorkspaceDir: task.workspaceDir,
    });
    try {
      const initialEval = await runIndependentGrader(task, sandbox);
      expect(initialEval.passed).toBe(false);

      await sandbox.writeFile(
        "verifier.mjs",
        `import crypto from "node:crypto";
export function verifyWebhookSignature(payload, signatureHeader, secret, nowSec) {
  if (typeof signatureHeader !== "string") return { valid: false, reason: "malformed_header" };
  const parts = Object.fromEntries(signatureHeader.split(",").map((p) => p.trim().split("=")));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1 || !/^[0-9a-f]+$/i.test(v1)) {
    return { valid: false, reason: "malformed_header" };
  }
  if (Math.abs(nowSec - t) > 300) {
    return { valid: false, reason: "timestamp_out_of_range" };
  }
  const expected = crypto.createHmac("sha256", secret).update(\`\${t}.\${payload}\`).digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(v1, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "invalid_signature" };
  }
  return { valid: true, timestamp: t };
}
export async function dispatchWebhookEvent(event, processedIds, handler) {
  if (processedIds.has(event.id)) return { status: "duplicate", eventId: event.id };
  await handler(event);
  processedIds.add(event.id);
  return { status: "processed", eventId: event.id };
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
    expect(exported.typescriptCode).toContain('toolExecution: "parallel"');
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
    // Prefix preserved: system + initial user
    expect(compacted[0].role).toBe("system");
    expect(compacted[1].role).toBe("user");
    // Next message must be an assistant turn (never an orphaned toolResult)
    expect(compacted[2].role).toBe("assistant");
    // Every toolResult must follow an assistant turn containing its toolCallId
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
    // Older kept toolResult was truncated, newest kept turn untouched
    const olderToolText = (compacted[3] as any).content[0].text as string;
    const newestToolText = (compacted[compacted.length - 2] as any).content[0].text as string;
    expect(olderToolText).toContain("[compacted by context_compaction]");
    expect(newestToolText.length).toBe(5000);
  });
});
