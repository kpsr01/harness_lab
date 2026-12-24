import Supermemory from "supermemory";

export interface MemoryItem {
  id: string;
  content: string;
  score?: number;
  metadata?: Record<string, unknown>;
}

export interface MemoryAdapter {
  readonly provider: "supermemory";
  readonly namespace: string;
  save(
    content: string,
    metadata?: Record<string, string | number | boolean>,
  ): Promise<{ id: string }>;
  search(query: string, limit?: number): Promise<MemoryItem[]>;
}

export function isSupermemoryConfigured(): boolean {
  return Boolean(process.env.SUPERMEMORY_API_KEY?.trim());
}

/**
 * Namespace-isolated Supermemory adapter.
 * Every experiment + agent role receives a dedicated namespace so baseline
 * and challenger runs can never leak memories across runs or experiments.
 */
export function createSupermemoryAdapter(namespace: string): MemoryAdapter {
  const apiKey = process.env.SUPERMEMORY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "SUPERMEMORY_API_KEY is not configured. Set SUPERMEMORY_API_KEY to enable Supermemory project memory.",
    );
  }

  const client = new Supermemory({ apiKey });

  return {
    provider: "supermemory",
    namespace,
    async save(content, metadata) {
      const response = await client.add(namespace, {
        content,
        metadata,
      });
      return { id: response.id };
    },
    async search(query, limit = 5) {
      const response = await client.search(namespace, {
        query,
        limit,
      });
      const items = Array.isArray(response.results) ? response.results : [];
      return items.map((item, idx) => {
        const rec = item as unknown as Record<string, unknown>;
        return {
          id: typeof rec.id === "string" ? rec.id : `mem-${idx}`,
          content:
            typeof rec.memory === "string"
              ? rec.memory
              : typeof rec.chunk === "string"
                ? rec.chunk
                : JSON.stringify(rec),
          score: typeof rec.similarity === "number" ? rec.similarity : undefined,
          metadata:
            rec.metadata && typeof rec.metadata === "object"
              ? (rec.metadata as Record<string, unknown>)
              : undefined,
        };
      });
    },
  };
}
