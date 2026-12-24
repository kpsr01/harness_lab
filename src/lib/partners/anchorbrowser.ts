export interface BrowserInspectionResult {
  url: string;
  sessionId: string;
  summary: string;
}

const API = "https://api.anchorbrowser.io/v1";

export function isAnchorBrowserConfigured(): boolean {
  return Boolean(
    process.env.ANCHORBROWSER_API_KEY?.trim() || process.env.ANCHOR_API_KEY?.trim(),
  );
}

/**
 * Deterministic, read-only inspection. Use a documented Anchor browser session
 * and Execute Code Snippet, rather than spawning another LLM agent inside the
 * experiment. The task text is context for our coding agent, never executable
 * code here. Always dispose the session, including on navigation failure.
 *
 * https://docs.anchorbrowser.io/api-reference/browser-sessions/start-browser-session
 * https://docs.anchorbrowser.io/api-reference/tools/execute-code-snippet
 */
export async function inspectUrlWithAnchorBrowser(params: {
  url: string;
  task: string;
  viewportWidth?: number;
  viewportHeight?: number;
}): Promise<BrowserInspectionResult> {
  const apiKey =
    process.env.ANCHORBROWSER_API_KEY?.trim() || process.env.ANCHOR_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ANCHORBROWSER_API_KEY is not configured.");
  }

  const viewportWidth = params.viewportWidth ?? 1280;
  const viewportHeight = params.viewportHeight ?? 800;
  if (!Number.isInteger(viewportWidth) || viewportWidth < 320 || viewportWidth > 1920 ||
      !Number.isInteger(viewportHeight) || viewportHeight < 320 || viewportHeight > 1440) {
    throw new Error("Anchor Browser viewport dimensions are out of range.");
  }
  const url = new URL(params.url);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Anchor Browser requires a public HTTPS preview URL.");
  }

  async function request<T>(endpoint: string, init: RequestInit, timeout = 25_000): Promise<T> {
    const response = await fetch(API + endpoint, {
      ...init,
      headers: { "anchor-api-key": apiKey!, "Content-Type": "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) throw new Error(`Anchor Browser ${init.method} failed (HTTP ${response.status}).`);
    return (await response.json()) as T;
  }

  const session = await request<{ data?: { id?: string } }>("/sessions", {
    method: "POST",
    // The provider's own deadline is the backstop if the serverless worker
    // disappears before finally runs. No proxy, identity or captcha service.
    body: JSON.stringify({ session: { timeout: { max_duration: 10, idle_timeout: 3 } }, browser: {} }),
  });
  const sessionId = session.data?.id;
  if (!sessionId) throw new Error("Anchor Browser did not return a session ID.");

  try {
    // URL is JSON-encoded; untrusted natural language cannot become executable.
    const code = `
      const errors = [];
      page.on('pageerror', (error) => { if (errors.length < 12) errors.push(String(error.message).slice(0, 240)); });
      page.on('console', (message) => {
        if (message.type() === 'error' && errors.length < 12) errors.push(message.text().slice(0, 240));
      });
      await page.setViewportSize({ width: ${viewportWidth}, height: ${viewportHeight} });
      const response = await page.goto(${JSON.stringify(url.href)}, { waitUntil: 'domcontentloaded', timeout: 15000 });
      if (!response || !response.ok()) throw new Error('Preview navigation failed (HTTP ' + (response?.status() ?? 'unknown') + ')');
      const snapshot = await page.evaluate(() => {
        const describe = (element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            tag: element.tagName.toLowerCase(),
            text: (element.textContent || '').trim().slice(0, 120),
            className: typeof element.className === 'string' ? element.className.slice(0, 120) : '',
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            clipped: element.scrollWidth > element.clientWidth + 1,
            color: style.color,
            background: style.backgroundColor,
            overflow: style.overflowX,
            display: style.display
          };
        };
        const elements = [...document.querySelectorAll('.filter-pill,button,a,input,select,[role=button],[aria-pressed]')]
          .filter((element) => element.getBoundingClientRect().width > 0).slice(0, 24).map(describe);
        return {
          title: document.title,
          viewport: [innerWidth, innerHeight],
          bodyText: (document.body?.innerText || '').slice(0, 1200),
          horizontalOverflow: document.documentElement.scrollWidth > innerWidth,
          interactiveElements: elements
        };
      });
      return { status: response.status(), ...snapshot, consoleErrors: errors };
    `;

    const result = await request<{ success: boolean; output?: string }>(
      `/tools/execute-code?sessionId=${encodeURIComponent(sessionId)}`,
      { method: "POST", body: JSON.stringify({ code }) },
      30_000,
    );
    if (!result.success || !result.output) {
      // Provider diagnostics may contain credentials, so keep the error generic.
      throw new Error("Anchor Browser could not inspect the rendered page.");
    }
    // Require the real JSON snapshot, not an opaque success flag.
    const parsed: unknown = JSON.parse(result.output);
    if (!parsed || typeof parsed !== "object" || !("interactiveElements" in parsed)) {
      throw new Error("Anchor Browser returned an unexpected inspection result.");
    }
    return {
      url: url.origin + url.pathname,
      sessionId,
      summary: JSON.stringify(parsed, null, 2).slice(0, 12_000),
    };
  } finally {
    await request(`/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }, 10_000)
      .catch(() => undefined);
  }
}
