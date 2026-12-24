export interface BrowserInspectionResult {
  url: string;
  sessionId: string;
  summary: string;
}

export function isAnchorBrowserConfigured(): boolean {
  return Boolean(
    process.env.ANCHORBROWSER_API_KEY?.trim() || process.env.ANCHOR_API_KEY?.trim(),
  );
}

/**
 * Anchor Browser adapter for headless browser inspection and visual debugging
 * using lazy-loaded anchorbrowser@1.0.0 so serverless routes do not load
 * playwright-core unless Anchor Browser is actively invoked.
 */
export async function inspectUrlWithAnchorBrowser(params: {
  url: string;
  task: string;
}): Promise<BrowserInspectionResult> {
  const apiKey =
    process.env.ANCHORBROWSER_API_KEY?.trim() || process.env.ANCHOR_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "ANCHORBROWSER_API_KEY is not configured. Set ANCHORBROWSER_API_KEY to use Anchor Browser inspection.",
    );
  }

  const { agentTask, createAnchorbrowserClient } = await import("anchorbrowser");
  const client = createAnchorbrowserClient({
    headers: { "anchor-api-key": apiKey },
  });

  const taskResult = await agentTask(params.task, {
    taskOptions: { url: params.url },
    client,
  });

  const summary =
    typeof taskResult === "string"
      ? taskResult
      : JSON.stringify(taskResult, null, 2).slice(0, 4000);

  const raw = taskResult as unknown as Record<string, unknown> | null;
  return {
    url: params.url,
    sessionId: typeof raw?.sessionId === "string" ? raw.sessionId : "anchor-task",
    summary,
  };
}
