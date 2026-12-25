export type ElapsedSource = {
  status: string;
  startedAt?: number;
  completedAt?: number;
  metrics: { elapsedMs: number };
};

const activeStatuses = new Set(["provisioning", "running", "grading"]);

export function isLiveElapsed(source: ElapsedSource | null, replay = false) {
  return !!source && !replay && activeStatuses.has(source.status) &&
    typeof source.startedAt === "number" && Number.isFinite(source.startedAt);
}

export function elapsedForDisplay(source: ElapsedSource | null, now: number, replay = false): number | null {
  if (!source) return null;
  const stored = Number.isFinite(source.metrics.elapsedMs) ? Math.max(0, source.metrics.elapsedMs) : 0;
  if (isLiveElapsed(source, replay)) return Math.max(stored, now - source.startedAt!, 0);
  return stored;
}

export function formatElapsed(ms: number | null, live = false): string {
  if (ms === null) return "—";
  if (live) return `${Math.floor(ms / 1000)}s`;
  return `${(ms / 1000).toFixed(1)}s`;
}
