import { describe, expect, it } from "vitest";
import { collectContextTurns, measureContext, parseContextTelemetry, providerUsage, serializedBytes, totalContextBytes } from "@/lib/analysis/context-microscope";

describe("context microscope", () => {
  it("partitions messages exactly once, based on identifiable retrieval roles", () => {
    const systemPrompt = "秘密";
    const tools = [{ name: "read", description: "file read" }];
    const messages = [
      { role: "user", content: "hello" },
      { role: "assistant", content: [{ type: "text", text: "working" }] },
      { role: "toolResult", toolName: "docs_fetch", content: "retrieval" },
      { role: "toolResult", toolName: "memory_search", content: "retrieval" },
      { role: "toolResult", toolName: "memory_search", isError: true, content: "failed" },
      { role: "toolResult", toolName: "read", content: "tool file" },
    ];
    const measured = measureContext({ systemPrompt, tools, messages });
    expect(measured.system).toBe(serializedBytes(systemPrompt));
    expect(measured.tools).toBe(serializedBytes(tools));
    expect(measured.retrieval).toBe(serializedBytes(messages[2]) + serializedBytes(messages[3]));
    expect(measured.toolResults).toBe(serializedBytes(messages[4]) + serializedBytes(messages[5]));
    expect(totalContextBytes(measured)).toBe(serializedBytes(systemPrompt) + serializedBytes(tools) + messages.reduce((sum, m) => sum + serializedBytes(m), 0));
    expect(JSON.stringify(measured)).not.toContain("秘密");
  });
  it("recognizes tools embedded in Pi's normalized system transcript", () => {
    const declarations = [{ name: "read", description: "file read", parameters: {} }];
    const systemMessage = { role: "system", content: "policy", timestamp: 0 };
    const measured = measureContext({ messages: [{ ...systemMessage, toolsAdded: declarations }] });
    expect(measured.tools).toBe(serializedBytes(declarations));
    expect(measured.system).toBe(serializedBytes(systemMessage));
  });
  it("keeps missing counts unknown, preserves zero, excludes raw provider content", () => {
    const data = providerUsage(1, { input: 0, cacheRead: 23, cacheWrite: -1, output: 7, secret: "secret" });
    expect(data).toEqual({ type: "context.v1.usage", turn: 1, input: 0, cacheRead: 23, cacheWrite: null, output: 7, reasoning: null });
    expect(parseContextTelemetry(JSON.stringify({ ...data, secret: "secret" }))).toEqual(data);
  });
  it("collects out-of-order request and usage, ignores malformed/legacy telemetry", () => {
    const request = { type: "context.v1.request", turn: 2, bytes: measureContext({ messages: [] }), messages: 0 };
    const usage = providerUsage(2, { output: 5 });
    const compaction = { type: "context.v1.compaction", turn: 2, beforeBytes: 100, afterBytes: 60, beforeMessages: 3, afterMessages: 2 };
    const events = [usage, { type: "old" }, request, compaction, { ...request, turn: -1 }, { ...request, bytes: { ...request.bytes, system: -1 } }].map(obj => ({ payloadJson: JSON.stringify(obj) }));
    expect(collectContextTurns(events)).toEqual([{ turn: 2, request, usage, compaction }]);
    expect(parseContextTelemetry("x".repeat(2001))).toBeNull();
  });
});

import { createModels, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/pi-ai";
import { runPiAgent, type PiRunEventPayload } from "@/lib/agent/pi-runner";
import { createDefaultChallengerHarness } from "@/lib/modules/registry";
import { LocalIsolatedSandbox } from "@/lib/partners/local-sandbox";
import { getTaskBySlug } from "@/lib/challenges/catalog";

it("captures actual normalized Pi requests, compaction, and usage using an offline model", async () => {
  const task = getTaskBySlug("react-kanban-bugfix")!;
  const sandbox = await LocalIsolatedSandbox.create({
    experimentId: "context-test", role: "challenger", sourceWorkspaceDir: task.workspaceDir,
  });
  try {
    const faux = fauxProvider();
    const models = createModels();
    models.setProvider(faux.provider);
    faux.setResponses([fauxAssistantMessage([fauxToolCall("read", { path: "board.mjs" })]), fauxAssistantMessage("Finished.")]);
    const events: PiRunEventPayload[] = [];
    const result = await runPiAgent({
      experimentId: "context-test", role: "challenger", harness: createDefaultChallengerHarness(["context_compaction"]),
      taskInstructions: "test-only private payload", sandbox,
      onEvent: (event) => { events.push(event); },
      testOverride: { model: faux.getModel(), streamFn: models.streamSimple.bind(models) },
    });
    expect(result.stoppedReason).toBe("completed");
    const turns = collectContextTurns(events);
    expect(turns).toHaveLength(2);
    expect(turns[0].request?.bytes.system).toBeGreaterThan(0);
    expect(turns[0].request?.bytes.tools).toBeGreaterThan(0);
    expect(turns[1].request?.bytes.toolResults).toBeGreaterThan(0);
    expect(turns[1].compaction).toBeDefined();
    expect(turns[1].usage?.output).not.toBeUndefined();
    expect(JSON.stringify(events.flatMap(e => e.payloadJson?.includes("context.v1.") ? [e.payloadJson] : []))).not.toContain("test-only private payload");
  } finally {
    await sandbox.destroy();
  }
});
