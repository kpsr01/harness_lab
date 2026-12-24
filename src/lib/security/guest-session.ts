import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isOperatorAuthenticated, isSameOrigin } from "./operator-session";

/** Frictionless visitor identity. This cookie carries no model credentials and
 * grants no operator permissions. It identifies only that browser's records. */
const GUEST_COOKIE = "harness_guest_session";
const TTL_SECONDS = 7 * 24 * 60 * 60;
function signingSecret(): string | undefined {
  const value = process.env.HARNESS_LAB_WORKER_TOKEN?.trim();
  return value && value.length >= 32 ? value : undefined;
}
function signature(payload: string, key: string) {
  return createHmac("sha256",key).update("harness-guest:v1:"+payload).digest("base64url");
}
function equal(a: string,b: string) {
  return timingSafeEqual(createHash("sha256").update(a).digest(),createHash("sha256").update(b).digest());
}
export function makeGuestCookie(): string | undefined {
  const key=signingSecret();
  if (!key) return undefined;
  const payload=`${Date.now()+TTL_SECONDS*1000}.${randomBytes(24).toString("base64url")}`;
  return payload+"."+signature(payload,key);
}
export function guestOwnerId(request: Request): string | null {
  const key=signingSecret();
  const cookie=(request.headers.get("cookie")??"").split(";").map(x=>x.trim()).find(x=>x.startsWith(GUEST_COOKIE+"="))?.slice(GUEST_COOKIE.length+1);
  if(!key||!cookie||cookie.length>256) return null;
  const [expiry, nonce, mac,...extra]=cookie.split(".");
  const exp=Number(expiry);
  if(extra.length||!Number.isSafeInteger(exp)||exp<=Date.now()||exp>Date.now()+TTL_SECONDS*1000||
    !nonce||!mac||!/^[A-Za-z0-9_-]{32}$/.test(nonce)||!/^[A-Za-z0-9_-]{43}$/.test(mac)) return null;
  return equal(mac,signature(expiry+"."+nonce,key))?nonce:null;
}
export function attachGuestCookie(response: NextResponse, value: string) {
  response.cookies.set(GUEST_COOKIE,value,{path:"/",httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production",maxAge:TTL_SECONDS});
}
export function requireRunner(request: Request): NextResponse|null {
  if(!isSameOrigin(request)) return NextResponse.json({error:"Cross-origin action is not allowed."},{status:403});
  if(isOperatorAuthenticated(request)||guestOwnerId(request)) return null;
  if(!signingSecret()) return NextResponse.json({error:"Live execution is not configured. Recorded evidence remains available."},{status:503});
  return NextResponse.json({error:"Refresh this page to start a visitor session. No access token is required."},{status:401});
}
