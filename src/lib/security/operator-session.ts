import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const SESSION_COOKIE = "harness_operator_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_REQUEST_BYTES = 256_000;

function accessToken(): string | undefined {
  const value = process.env.HARNESS_LAB_ACCESS_TOKEN?.trim();
  return value && value.length >= 32 ? value : undefined;
}

export function allowLocalBackend(): boolean {
  return process.env.NODE_ENV !== "production" && process.env.HARNESS_LAB_ALLOW_LOCAL === "1";
}

export function isOperatorRequired(): boolean {
  // Fail closed in deployed environments. Local mode deliberately requires an opt-in.
  return process.env.NODE_ENV === "production" || Boolean(process.env.HARNESS_LAB_ACCESS_TOKEN) || !allowLocalBackend();
}

function equalSecrets(left: string, right: string): boolean {
  return timingSafeEqual(createHash("sha256").update(left).digest(), createHash("sha256").update(right).digest());
}

export function verifyOperatorToken(value: string): boolean {
  const expected = accessToken();
  return Boolean(expected && value.length <= 2048 && equalSecrets(expected, value));
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update("harness-operator:" + payload).digest("base64url");
}

export function makeSessionCookie(): string {
  const secret = accessToken();
  if (!secret) throw new Error("Operator access is not configured.");
  const payload = `${Date.now() + SESSION_TTL_MS}.${randomBytes(24).toString("base64url")}`;
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySessionCookie(value: string | undefined): boolean {
  if (!value || value.length > 512) return false;
  const secret = accessToken();
  if (!secret) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [expires, nonce, signature] = parts;
  const expiration = Number(expires);
  if (!Number.isSafeInteger(expiration) || expiration <= Date.now() || expiration > Date.now() + SESSION_TTL_MS || !/^[\w-]{32}$/.test(nonce)) return false;
  return equalSecrets(signature, sign(`${expires}.${nonce}`, secret));
}

export function isOperatorAuthenticated(request: Request): boolean {
  if (!isOperatorRequired()) return true;
  const header = request.headers.get("cookie") ?? "";
  const session = header.split(";").map((c) => c.trim()).find((c) => c.startsWith(SESSION_COOKIE + "="))?.slice(SESSION_COOKIE.length + 1);
  return verifySessionCookie(session);
}

export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  return !origin || origin === new URL(request.url).origin;
}

export function requireOperator(request: Request): NextResponse | null {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin action is not allowed." }, { status: 403 });
  if (isOperatorRequired() && !accessToken()) {
    return NextResponse.json({ error: "Live operator access has not been configured. Saved demo runs remain available." }, { status: 503 });
  }
  if (!isOperatorAuthenticated(request)) {
    return NextResponse.json({ error: "Sign in as an operator to launch or cancel paid experiments." }, { status: 401 });
  }
  return null;
}

export function attachSessionCookie(response: NextResponse, signedValue: string): void {
  response.cookies.set(SESSION_COOKIE, signedValue, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function boundedJson(request: Request, limit = MAX_REQUEST_BYTES): Promise<unknown> {
  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    throw new Error("Expected application/json.");
  }
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > limit) throw new Error("Request body is too large.");
  if (!request.body) throw new Error("Request body is required.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error("Request body is too large.");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

export function operatorSessionStatus(request: Request) {
  return {
    required: isOperatorRequired(),
    configured: Boolean(accessToken()) || !isOperatorRequired(),
    authenticated: isOperatorAuthenticated(request),
    allowLocalBackend: allowLocalBackend(),
    workerConfigured: (process.env.HARNESS_LAB_WORKER_TOKEN?.trim().length ?? 0) >= 32,
  };
}
