import * as Sentry from "@sentry/nextjs";

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{12,}/g,
  /(?:gh[pousr]_|github_pat_|ibk_|pk_|sk_live_|pk_live_)[A-Za-z0-9_-]{12,}/gi,
  /AIza[A-Za-z0-9_-]{20,}/g,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,
  /Bearer\s+[A-Za-z0-9._-]{10,}/gi,
  /(api[_-]?key|token|secret|password)\s*[:=]\s*["']?[^\s"',]+/gi,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
];

let initialized = false;

export function redactSensitiveText(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, "[REDACTED]");
  }
  // Preview capability parameters and third-party tokenized URLs must
  // not appear in traces / error messages.
  out = out.replace(/https?:\/\/[^\s"'<>]+/gi, (url) => {
    try {
      const parsed = new URL(url);
      return parsed.origin + parsed.pathname;
    } catch {
      return "[REDACTED URL]";
    }
  });
  // Also catch exact configured keys, regardless of their provider format.
  for (const [name, value] of Object.entries(process.env)) {
    if (value && value.length >= 8 && /(?:KEY|SECRET|TOKEN|PASSWORD|DSN)/i.test(name)) {
      out = out.split(value).join("[REDACTED]");
    }
  }
  return out;
}

export function isSentryConfigured(): boolean {
  return Boolean(
    process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim(),
  );
}

export function initServerSentry(): void {
  if (initialized) return;
  const dsn = process.env.SENTRY_DSN?.trim() || process.env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;

  Sentry.init({
    dsn,
    tracesSampleRate: 0.15,
    traceLifecycle: "stream",
    // SDK v11 streams spans by default; beforeSendTransaction alone would not
    // redact those. Preserve timings and operation type, not request details.
    beforeSendSpan(span) {
      const allowed = ["sentry.op", "sentry.origin", "sentry.kind"];
      // Only our explicit operation labels are preserved. Auto-instrumented
      // spans may contain arbitrary request/file content as their names.
      span.name = /^(?:anchorbrowser|daytona|firecrawl|supermemory|instabox|workos|mastra)\.[a-z_]+$/.test(span.name)
        ? span.name : "instrumented operation";
      span.attributes = Object.fromEntries(Object.entries(span.attributes)
        .filter(([key]) => allowed.includes(key))
        .map(([key, value]) => [key, redactSensitiveText(String(value))]));
      delete span.links;
      return span;
    },
    // No source prompts, tool output, headers, bodies or request breadcrumbs.
    beforeBreadcrumb() { return null; },
    beforeSend(event) {
      delete event.request;
      delete event.user;
      delete event.extra;
      delete event.breadcrumbs;
      delete event.contexts;
      if (event.tags) {
        event.tags = Object.fromEntries(
          Object.entries(event.tags)
            .filter(([key]) => ["route", "role", "partnerId", "operationName", "experimentId"].includes(key))
            .map(([key, value]) => [key, redactSensitiveText(String(value))]),
        );
      }
      if (event.message) {
        event.message = redactSensitiveText(event.message);
      }
      if (event.exception?.values) {
        for (const ex of event.exception.values) {
          if (ex.value) {
            ex.value = redactSensitiveText(ex.value);
          }
          if (ex.stacktrace?.frames) {
            for (const frame of ex.stacktrace.frames) {
              delete frame.vars;
              delete frame.pre_context;
              delete frame.context_line;
              delete frame.post_context;
            }
          }
        }
      }
      return event;
    },
    beforeSendTransaction(event) {
      delete event.request;
      delete event.user;
      delete event.extra;
      delete event.breadcrumbs;
      if (event.transaction) event.transaction = redactSensitiveText(event.transaction);
      // Preserve span timing and operation identity, discard auto-captured
      // request bodies, SQL, URLs, headers, and other arbitrary attributes.
      if (event.spans) {
        for (const span of event.spans) {
          if (span.description) span.description = redactSensitiveText(span.description);
          span.data = {};
        }
      }
      return event;
    },
  });
  initialized = true;
}

export function captureRedactedError(
  error: unknown,
  context: Record<string, string | number | boolean | undefined>,
): void {
  initServerSentry();
  // Never send raw source or arbitrary tool-output text to monitoring. HTTP
  // status and operation tags are sufficient to diagnose provider availability
  // while the protected Convex record keeps the relevant run evidence.
  const raw = error instanceof Error ? error.message : String(error);
  const httpStatus = raw.match(/\bHTTP\s+([1-5][0-9]{2})\b/i)?.[1];
  const message = httpStatus ? `Harness Lab operation failed (HTTP ${httpStatus})` : "Harness Lab operation failed";

  if (!isSentryConfigured()) return;

  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(context)) {
      if (v !== undefined) {
        scope.setTag(k, redactSensitiveText(String(v)));
      }
    }
    Sentry.captureException(new Error(message));
  });
}

export async function tracePartnerCall<T>(
  operationName: string,
  partnerId: string,
  fn: () => Promise<T>,
): Promise<T> {
  initServerSentry();
  if (!isSentryConfigured()) {
    return await fn();
  }
  return await Sentry.startSpan(
    {
      name: operationName,
      op: `partner.${partnerId}`,
    },
    async () => {
      try {
        return await fn();
      } catch (err) {
        captureRedactedError(err, { partnerId, operationName });
        throw err;
      }
    },
  );
}
