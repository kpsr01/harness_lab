// Content-free measurements of the Pi context passed to the stream adapter.
// These are local serialized UTF-8 byte counts, not a provider's tokenizer or
// exact wire payload. Do not add snippets, names, IDs, or raw provider payloads.
export const contextCategories = [
  "system", "tools", "user", "assistant", "toolResults", "retrieval", "other",
] as const;
export type ContextCategory = typeof contextCategories[number];
export type ContextBreakdown = Record<ContextCategory, number>;

export type ContextTelemetry =
  | { type: "context.v1.request"; turn: number; bytes: ContextBreakdown; messages: number }
  | { type: "context.v1.compaction"; turn: number; beforeBytes: number; afterBytes: number; beforeMessages: number; afterMessages: number }
  | { type: "context.v1.usage"; turn: number; input: number | null; cacheRead: number | null; cacheWrite: number | null; output: number | null; reasoning: number | null };

const utf8 = new TextEncoder();
export function serializedBytes(value: unknown): number {
  try { return utf8.encode(JSON.stringify(value) ?? "").byteLength; }
  catch { return 0; }
}

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" ? value as Record<string, unknown> : {};

export function measureContext(context: { systemPrompt?: unknown; tools?: readonly unknown[]; messages: readonly unknown[] }): ContextBreakdown {
  const bytes: ContextBreakdown = {
    system: serializedBytes(context.systemPrompt),
    tools: context.tools?.length ? serializedBytes(context.tools) : 0,
    user: 0, assistant: 0, toolResults: 0, retrieval: 0, other: 0,
  };
  for (const raw of context.messages) {
    const message = record(raw);
    // Pi normalizes the prompt and tool declarations into system messages
    // (toolsAdded/toolsRemoved). Split those fields so tool cost isn't
    // incorrectly attributed to the system prompt.
    if (message.role === "system") {
      const { toolsAdded, toolsRemoved, ...systemMessage } = message;
      bytes.system += serializedBytes(systemMessage);
      bytes.tools += serializedBytes(toolsAdded) + serializedBytes(toolsRemoved);
      continue;
    }
    // Measure message content plus its serialized local metadata. Categorize
    // retrieval separately only for known retrieval tool responses.
    const category: ContextCategory =
      message.role === "user" ? "user" :
      message.role === "assistant" ? "assistant" :
      message.role === "toolResult"
        ? !message.isError && ["memory_search", "docs_fetch", "docs_search"].includes(String(message.toolName)) ? "retrieval" : "toolResults"
        : "other";
    bytes[category] += serializedBytes(raw);
  }
  return bytes;
}

export const totalContextBytes = (bytes: ContextBreakdown) =>
  contextCategories.reduce((sum, category) => sum + bytes[category], 0);

const measurement = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 1e12 ? value : null;
export function providerUsage(turn: number, raw: unknown): ContextTelemetry {
  const usage = record(raw);
  return {
    type: "context.v1.usage", turn, input: measurement(usage.input), cacheRead: measurement(usage.cacheRead),
    cacheWrite: measurement(usage.cacheWrite), output: measurement(usage.output), reasoning: measurement(usage.reasoning),
  };
}

// Reconstruct only the known numeric fields; ignore arbitrary input fields.
export function parseContextTelemetry(payload?: string): ContextTelemetry | null {
  if (!payload || payload.length > 2000) return null;
  try {
    const raw = record(JSON.parse(payload));
    const turn = measurement(raw.turn);
    if (!turn || turn > 10000) return null;
    if (raw.type === "context.v1.request") {
      const bytes = {} as ContextBreakdown;
      for (const category of contextCategories) {
        const count = measurement(record(raw.bytes)[category]);
        if (count == null) return null;
        bytes[category] = count;
      }
      const messages = measurement(raw.messages);
      if (messages === null) return null;
      return { type: raw.type, turn, bytes, messages };
    }
    if (raw.type === "context.v1.compaction") {
      const beforeBytes = measurement(raw.beforeBytes), afterBytes = measurement(raw.afterBytes);
      const beforeMessages = measurement(raw.beforeMessages), afterMessages = measurement(raw.afterMessages);
      if (beforeBytes === null || afterBytes === null || beforeMessages === null || afterMessages === null) return null;
      return { type: raw.type, turn, beforeBytes, afterBytes, beforeMessages, afterMessages };
    }
    if (raw.type === "context.v1.usage") return providerUsage(turn, raw);
  } catch { /* Legacy and malformed events have no measurements. */ }
  return null;
}

export interface ContextTurn {
  turn: number;
  request?: Extract<ContextTelemetry, { type: "context.v1.request" }>;
  compaction?: Extract<ContextTelemetry, { type: "context.v1.compaction" }>;
  usage?: Extract<ContextTelemetry, { type: "context.v1.usage" }>;
}

export function collectContextTurns(events: readonly { payloadJson?: string }[]): ContextTurn[] {
  const turns = new Map<number, ContextTurn>();
  for (const event of events) {
    const data = parseContextTelemetry(event.payloadJson);
    if (!data) continue;
    const entry = turns.get(data.turn) ?? { turn: data.turn };
    if (data.type === "context.v1.request") entry.request = data;
    else if (data.type === "context.v1.compaction") entry.compaction = data;
    else entry.usage = data;
    turns.set(data.turn, entry);
  }
  return [...turns.values()].sort((a, b) => a.turn - b.turn);
}
