import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  boundedJson,
  clearSessionCookie,
  isSameOrigin,
  makeSessionCookie,
  operatorSessionStatus,
  verifyOperatorToken,
} from "@/lib/security/operator-session";

import { attachGuestCookie, guestOwnerId, makeGuestCookie } from "@/lib/security/guest-session";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const existingGuest = guestOwnerId(request);
  const guestCookie = existingGuest ? undefined : makeGuestCookie();
  const admin = operatorSessionStatus(request);
  const response = NextResponse.json({...admin, required:false, adminRequired:admin.required, guestReady: Boolean(existingGuest || guestCookie)}, { headers: { "Cache-Control": "no-store" } });
  if(guestCookie) attachGuestCookie(response,guestCookie);
  return response;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin action is not allowed." }, { status: 403 });
  try {
    const body = await boundedJson(request, 4096) as { token?: unknown } | null;
    if (typeof body?.token !== "string" || !verifyOperatorToken(body.token)) {
      return NextResponse.json({ error: "Invalid operator token." }, { status: 401 });
    }
    const response = NextResponse.json({ authenticated: true }, { headers: { "Cache-Control": "no-store" } });
    attachSessionCookie(response, makeSessionCookie());
    return response;
  } catch {
    return NextResponse.json({ error: "Invalid session request." }, { status: 400 });
  }
}

export function DELETE(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin action is not allowed." }, { status: 403 });
  const response = NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
  clearSessionCookie(response);
  return response;
}
