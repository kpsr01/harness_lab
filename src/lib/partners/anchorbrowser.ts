import { AnchorCdp } from "./anchor-cdp";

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
 * and a client-side CDP connection. This uses the ordinary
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
  /** Browser-only JavaScript body for the disposable app preview. */
  code?: string;
  /** Run the same program at up to three widths in one disposable preview session. */
  widths?: number[];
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

  const codeMode = params.code !== undefined;
  const widths = params.widths;
  if (widths !== undefined && (!codeMode || !Array.isArray(widths) || widths.length < 1 || widths.length > 3 ||
      new Set(widths).size !== widths.length || widths.some(w => !Number.isInteger(w) || w < 320 || w > 1920))) {
    throw new Error("Browser sweep requires DOM code mode and 1–3 distinct valid viewport widths.");
  }
  if (codeMode && (!/^\/api\/preview\/[a-zA-Z0-9]+$/.test(url.pathname) ||
      !params.code?.trim() || params.code.length > 4000)) {
    throw new Error("DOM code mode requires this run's preview and a JavaScript body of 1–4000 characters.");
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

  let browser: AnchorCdp | undefined;
  let stage = "CDP connection";
  try {
    const endpoint = new URL(session.data?.cdp_url ?? "");
    // A CDP websocket is a bearer capability. Never expose it in logs/results.
    if (endpoint.protocol !== "wss:" || endpoint.hostname !== "connect.anchorbrowser.io" ||
        endpoint.username || endpoint.password || endpoint.port) {
      throw new Error("Unexpected CDP endpoint");
    }
    browser = await AnchorCdp.connect(endpoint.href);
    stage = "page inspection";
    const targetList = await browser.call<{targetInfos: {type: string; targetId: string}[]}>("Target.getTargets");
    const target = targetList.targetInfos.find(t => t.type === "page") ??
      await browser.call<{targetId: string}>("Target.createTarget", {url:"about:blank"});
    const {sessionId: targetSession} = await browser.call<{sessionId: string}>("Target.attachToTarget", {targetId:target.targetId, flatten:true});
    await browser.call("Page.enable", {}, targetSession);
    await browser.call("Network.enable", {}, targetSession);
    await browser.call("Runtime.enable", {}, targetSession);
    await browser.call("Emulation.setDeviceMetricsOverride", {
      width:viewportWidth,height:viewportHeight,deviceScaleFactor:1,mobile:false,
    }, targetSession);
    const errors: string[] = [];
    let status: number | undefined;
    let previewCsp = "";
    browser.subscribe(event => {
      if (event.sessionId !== targetSession) return;
      if (event.method === "Network.responseReceived" && event.params?.type === "Document" &&
          event.params?.response?.url === url.href) {
        status = event.params.response.status;
        const headers = event.params.response.headers ?? {};
        previewCsp = String(Object.entries(headers).find(([name]) => name.toLowerCase() === "content-security-policy")?.[1] ?? "");
      }
      if (errors.length < 12 && event.method === "Runtime.exceptionThrown") errors.push("Page script error");
      if (errors.length < 12 && event.method === "Runtime.consoleAPICalled" && event.params?.type === "error") errors.push("Console error");
    });
    const nav = await browser.call<{errorText?: string}>("Page.navigate", {url:url.href}, targetSession, 15_000);
    if (nav.errorText) throw new Error("Preview navigation unsuccessful");
    const deadline = Date.now() + 15_000;
    let ready = false;
    while (Date.now() < deadline) {
      const result = await browser.call<{result?: {value?: {href: string; ready: string}}}>("Runtime.evaluate", {
        expression:"({href: location.href, ready: document.readyState})",returnByValue:true,
      }, targetSession, 2_000).catch(() => null);
      if (result?.result?.value?.href === url.href && result.result.value.ready !== "loading" && status !== undefined) {
        ready = true; break;
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!ready || status === undefined || status < 200 || status >= 300) throw new Error("Preview navigation unsuccessful");
    if (codeMode) {
      // Restrict generated JavaScript to the fresh, CSP-sandboxed task preview.
      // The program runs inside remote Chromium, never in the Node worker or
      // with the Anchor credentials. Block all subsequent page network requests.
      if (!previewCsp.includes("sandbox allow-scripts") || !previewCsp.includes("connect-src 'none'")) {
        throw new Error("Preview does not have the required isolation policy");
      }
      await browser.call("Network.setBlockedURLs", {urls:["*"]}, targetSession);
      const execute = async () => {
        const executed = await browser!.call<{result?: {value?: string}; exceptionDetails?: unknown}>("Runtime.evaluate", {
          expression: `(async () => { await new Promise(resolve=>setTimeout(resolve,60)); const output = await (async () => {\n${params.code}\n})(); return JSON.stringify(output ?? null).slice(0, 12000); })()`,
          returnByValue:true, awaitPromise:true, timeout:8000,
        }, targetSession, 10_000);
        if (executed.exceptionDetails || typeof executed.result?.value !== "string") {
          throw new Error("DOM code failed to return a JSON result");
        }
        return executed.result.value;
      };
      let output: string;
      if (widths) {
        const results: {width:number; result:unknown}[]=[];
        for (const width of widths) {
          await browser.call("Emulation.setDeviceMetricsOverride", {width,height:viewportHeight,deviceScaleFactor:1,mobile:false},targetSession);
          results.push({width,result:JSON.parse(await execute())});
        }
        output=JSON.stringify({results});
        if(output.length>12000) throw new Error("Sweep returned too much data; return concise results.");
      } else output=await execute();
      for (const value of url.searchParams.values()) {
        if (value) output = output.split(value).join("[REDACTED]");
      }
      return {url:url.origin + url.pathname,summary:output};
    }
    const evaluated = await browser.call<{result?: {value?: {interactiveElements: unknown[]}}; exceptionDetails?: unknown}>("Runtime.evaluate", {
      expression: `(() => {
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
      })()`,
      returnByValue:true, awaitPromise:true,
    }, targetSession);
    const snapshot = evaluated.result?.value;
    if (evaluated.exceptionDetails || !snapshot || !Array.isArray(snapshot.interactiveElements)) {
      throw new Error("Unexpected inspection result");
    }
    return {
      url: url.origin + url.pathname,
      summary: JSON.stringify({ status, ...snapshot, consoleErrors: errors }, null, 2).slice(0, 12_000),
    };
  } catch (error) {
    // CDP error messages may include the credential-bearing CDP and preview URLs.
    const status = error instanceof Error && /(?:HTTP|status(?: code)?|Unexpected server response:)\s*(401|402|403|429)\b/i.exec(error.message);
    const known = error instanceof Error && ["DOM code failed to return a JSON result","Sweep returned too much data; return concise results.","Preview does not have the required isolation policy"].includes(error.message);
    throw new Error(known ? "Anchor Browser: " + (error as Error).message : `Anchor Browser ${stage} failed${status ? " (HTTP " + status[1] + ")" : ""}.`);
  } finally {
    // End the actual remote resource even if connection or navigation failed.
    await request(`/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }, 10_000)
      .catch(() => undefined);
    browser?.close();
  }
}
