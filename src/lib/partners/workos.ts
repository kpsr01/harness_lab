import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { attachSessionCookie, makeSessionCookie } from "@/lib/security/operator-session";

const AUTHORITY = "https://api.workos.com/user_management";
const OAUTH_COOKIE = "harness_workos_state";
const TTL_SECONDS = 300;

interface WorkOSConfig {
  clientId: string;
  apiKey: string;
  redirectUri: URL;
  allowedUserIds: Set<string>;
  signingSecret: string;
}

function getConfig(): WorkOSConfig | null {
  const clientId = process.env.WORKOS_CLIENT_ID?.trim();
  const apiKey = process.env.WORKOS_API_KEY?.trim();
  const redirect = process.env.WORKOS_REDIRECT_URI?.trim();
  const signingSecret = process.env.HARNESS_LAB_ACCESS_TOKEN?.trim();
  const allowedUserIds = new Set((process.env.WORKOS_OPERATOR_USER_IDS ?? "")
    .split(",").map((id) => id.trim()).filter((id) => /^user_[A-Za-z0-9]+$/.test(id)));
  if (!clientId || !apiKey || !redirect || !signingSecret || signingSecret.length < 32 || !allowedUserIds.size) return null;
  try {
    const redirectUri = new URL(redirect);
    if (redirectUri.username || redirectUri.password || redirectUri.search || redirectUri.hash ||
        redirectUri.pathname !== "/api/auth/workos/callback" ||
        (redirectUri.protocol !== "https:" &&
         !(process.env.NODE_ENV !== "production" && redirectUri.protocol === "http:" &&
           ["localhost", "127.0.0.1"].includes(redirectUri.hostname)))) return null;
    return { clientId, apiKey, redirectUri, allowedUserIds, signingSecret };
  } catch {
    return null;
  }
}

export function isWorkOSConfigured(): boolean { return Boolean(getConfig()); }

function mac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update("harness-workos-pkce:" + payload).digest("base64url");
}

function equals(a: string, b: string): boolean {
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

function readStateCookie(request: Request): string | undefined {
  return (request.headers.get("cookie") ?? "").split(";")
    .map((part) => part.trim()).find((part) => part.startsWith(OAUTH_COOKIE + "="))
    ?.slice(OAUTH_COOKIE.length + 1);
}

function setStateCookie(response: NextResponse, value: string, maxAge: number) {
  response.cookies.set(OAUTH_COOKIE, value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // OAuth callback is a top-level navigation from WorkOS.
    path: "/api/auth/workos",
    maxAge,
  });
}

function failed(status: number): NextResponse {
  const response = NextResponse.json({ error: "WorkOS sign-in unavailable, expired, or unauthorized." }, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  setStateCookie(response, "", 0);
  return response;
}

/**
 * Hosted WorkOS AuthKit sign-in with an explicit operator ID allowlist.
 * OAuth authenticates a person; it does not authorize every signed-in user to
 * spend cloud credits. No provider refresh/access token reaches the client.
 * https://workos.com/docs/reference/authkit/authentication/get-authorization-url
 * https://workos.com/docs/reference/authkit/authentication
 */
export function startWorkOSLogin(request: Request): NextResponse {
  const config = getConfig();
  if (!config || new URL(request.url).origin !== config.redirectUri.origin) return failed(503);
  const state = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const expires = Date.now() + TTL_SECONDS * 1000;
  const payload = `${expires}.${state}.${verifier}`;
  const signedState = `${payload}.${mac(payload, config.signingSecret)}`;

  const authorization = new URL(AUTHORITY + "/authorize");
  authorization.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri.href,
    provider: "authkit",
    response_type: "code",
    screen_hint: "sign-in",
    state,
    code_challenge_method: "S256",
    code_challenge: challenge,
  }).toString();
  const response = NextResponse.redirect(authorization, 303);
  response.headers.set("Cache-Control", "no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  setStateCookie(response, signedState, TTL_SECONDS);
  return response;
}

export async function finishWorkOSLogin(request: Request): Promise<NextResponse> {
  const config = getConfig();
  const callback = new URL(request.url);
  if (!config || callback.origin !== config.redirectUri.origin || callback.pathname !== config.redirectUri.pathname) {
    return failed(503);
  }
  const raw = readStateCookie(request);
  const tokenState = callback.searchParams.get("state");
  const code = callback.searchParams.get("code");
  if (callback.searchParams.has("error") || !raw || raw.length > 300 || !tokenState ||
      tokenState.length > 100 || !code || code.length > 2048) return failed(400);
  const parts = raw.split(".");
  if (parts.length !== 4) return failed(400);
  const [expiration, expectedState, verifier, signature] = parts;
  const expiry = Number(expiration);
  if (!Number.isSafeInteger(expiry) || expiry <= Date.now() || expiry > Date.now() + TTL_SECONDS * 1000 ||
      !/^[\w-]{43}$/.test(verifier) || !/^[\w-]{43}$/.test(expectedState) ||
      !equals(tokenState, expectedState) || !equals(signature, mac(parts.slice(0, 3).join("."), config.signingSecret))) {
    return failed(400);
  }

  try {
    const exchange = await fetch(AUTHORITY + "/authenticate", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.apiKey,
        code_verifier: verifier,
        grant_type: "authorization_code",
        code,
      }),
    });
    if (!exchange.ok) return failed(401);
    const authenticated = (await exchange.json()) as { user?: { id?: string }; impersonator?: unknown };
    if (authenticated.impersonator || !authenticated.user?.id ||
        !config.allowedUserIds.has(authenticated.user.id)) return failed(403);
    const response = NextResponse.redirect(new URL("/", config.redirectUri), 303);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    setStateCookie(response, "", 0);
    attachSessionCookie(response, makeSessionCookie());
    return response;
  } catch {
    return failed(502);
  }
}
