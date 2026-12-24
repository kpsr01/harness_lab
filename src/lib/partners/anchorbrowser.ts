import { chromium, type Browser } from "playwright";

export interface BrowserInspectionResult {
  url: string;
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
 * and client-side Playwright over its returned CDP URL. This uses the ordinary
 * browser session API, not the separate paid hosted Code Execution API.
 * Task text never becomes executable code. Always dispose the remote session.
 *
 * https://docs.anchorbrowser.io/api-reference/browser-sessions/start-browser-session
 * https://docs.anchorbrowser.io/use-cases/bot-detection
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
    if (!response.ok) {
      // Provider bodies can contain credentials. Only surface a known, fixed category.
      const body = await response.json().catch(() => null);
      const raw = body?.error?.message ?? body?.error ?? body?.message;
      const reason = raw === "Project cost limit reached" ? " Project cost limit reached."
        : raw === "User is locked" ? " Account is locked."
        : raw === "Insufficient credits balance" ? " Insufficient credits."
        : "";
      throw new Error(`Anchor Browser ${init.method === "POST" ? "session creation" : "session cleanup"} failed (HTTP ${response.status}).${reason}`);
    }
    return (await response.json()) as T;
  }

  const session = await request<{ data?: { id?: string; cdp_url?: string } }>("/sessions", {
    method: "POST",
    // The provider's own deadline is the backstop if the serverless worker
    // disappears before finally runs. No proxy, identity or captcha service.
    body: JSON.stringify({ session: { timeout: { max_duration: 10, idle_timeout: 3 } }, browser: {} }),
  });
  const sessionId = session.data?.id;
  if (!sessionId) throw new Error("Anchor Browser did not return a session ID.");

  let browser: Browser | undefined;
  let stage = "CDP connection";
  try {
    const endpoint = new URL(session.data?.cdp_url ?? "");
    // A CDP websocket is a bearer capability. Never expose it in logs/results.
    if (endpoint.protocol !== "wss:" || endpoint.hostname !== "connect.anchorbrowser.io" ||
        endpoint.username || endpoint.password || endpoint.port) {
      throw new Error("Unexpected CDP endpoint");
    }
    browser = await chromium.connectOverCDP(endpoint.href, { timeout: 20_000 });
    stage = "page inspection";
    const context = browser.contexts()[0];
    if (!context) throw new Error("No browser context");
    context.setDefaultTimeout(10_000);
    const page = context.pages()[0] ?? await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", () => { if (errors.length < 12) errors.push("Page script error"); });
    page.on("console", message => {
      if (message.type() === "error" && errors.length < 12) errors.push("Console error");
    });
    await page.setViewportSize({ width: viewportWidth, height: viewportHeight });
    const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 15_000 });
    if (!response?.ok()) throw new Error("Preview navigation unsuccessful");
    const snapshot = await page.evaluate(() => {
        const describe = (element: Element) => {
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
    if (!snapshot || !Array.isArray(snapshot.interactiveElements)) {
      throw new Error("Unexpected inspection result");
    }
    return {
      url: url.origin + url.pathname,
      summary: JSON.stringify({ status: response.status(), ...snapshot, consoleErrors: errors }, null, 2).slice(0, 12_000),
    };
  } catch (error) {
    // Playwright error messages may include the credential-bearing CDP and preview URLs.
    const status = error instanceof Error && /(?:HTTP|status(?: code)?|Unexpected server response:)\s*(401|402|403|429)\b/i.exec(error.message);
    throw new Error(`Anchor Browser ${stage} failed${status ? " (HTTP " + status[1] + ")" : ""}.`);
  } finally {
    // End the actual remote resource even if connection or navigation failed.
    await request(`/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }, 10_000)
      .catch(() => undefined);
    if (browser) {
      const closing = browser.close().catch(() => undefined);
      const timeout = new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        timer.unref?.();
        void closing.finally(() => clearTimeout(timer));
      });
      await Promise.race([closing, timeout]);
    }
  }
}
