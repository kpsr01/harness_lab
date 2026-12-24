import * as Sentry from "@sentry/nextjs";

const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9_-]{12,}/g,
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
    tracesSampleRate: 0.25,
    beforeSend(event) {
      if (event.message) {
        event.message = redactSensitiveText(event.message);
      }
      if (event.exception?.values) {
        for (const ex of event.exception.values) {
          if (ex.value) {
            ex.value = redactSensitiveText(ex.value);
          }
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
  const message =
    error instanceof Error ? redactSensitiveText(error.message) : redactSensitiveText(String(error));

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
