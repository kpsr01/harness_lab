import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as bootstrap } from "../src/app/api/session/route";
import { guestOwnerId, makeGuestCookie, requireRunner } from "../src/lib/security/guest-session";
import { isOperatorAuthenticated, requireOperator } from "../src/lib/security/operator-session";
import { requestCancellation } from "../convex/experiments";

const token="worker-test-value-at-least-32-characters";
const host="https://lab.test";
beforeEach(()=>{vi.stubEnv("NODE_ENV","production");vi.stubEnv("HARNESS_LAB_WORKER_TOKEN",token);vi.stubEnv("HARNESS_LAB_ACCESS_TOKEN","separate-admin-token-at-least-32-characters");});
afterEach(()=>vi.unstubAllEnvs());
function visitor(value:string|undefined=makeGuestCookie(), origin=host) {
  return new Request(host+"/api/experiments",{headers:{cookie:`harness_guest_session=${value??""}`, origin}});
}
describe("public visitor sessions",()=>{
  it("bootstraps signed anonymous identity on initial session GET without token entry",async()=>{
    const resp=bootstrap(new Request(host+"/api/session"));
    const body=await resp.json();
    expect(body.authenticated).toBe(false);
    expect(body.guestReady).toBe(true);
    const cookie=resp.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    const req=new Request(host+"/api/experiments",{headers:{cookie:cookie.split(";")[0]}});
    expect(guestOwnerId(req)).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(requireRunner(req)).toBeNull();
    expect(isOperatorAuthenticated(req)).toBe(false);
    expect(requireOperator(req)?.status).toBe(401);
  });
  it("rejects forged and cross-origin identities and issues distinct visitors",()=>{
    const first=makeGuestCookie()!, second=makeGuestCookie()!;
    expect(guestOwnerId(visitor(first))).not.toBe(guestOwnerId(visitor(second)));
    expect(guestOwnerId(visitor(first+"a"))).toBeNull();
    expect(requireRunner(visitor(first,"https://other.test"))?.status).toBe(403);
    expect(requireRunner(visitor(first+"a"))?.status).toBe(401);
  });
  it("does not unlock paid launch without server worker setup",async()=>{
    vi.stubEnv("HARNESS_LAB_WORKER_TOKEN","");
    const resp=bootstrap(new Request(host+"/api/session"));
    expect((await resp.json()).guestReady).toBe(false);
    expect(requireRunner(new Request(host+"/api/experiments"))?.status).toBe(503);
  });
  it("only the owning visitor or authorized operator can cancel even a published run",async()=>{
    const exp={_id:"experiment",status:"running",guestOwnerId:"ownerA",publicDemo:true,cancelRequestedAt:undefined};
    let updates=0;
    const ctx={db:{get:async()=>exp,patch:async()=>{updates++;}}};
    const handler=(requestCancellation as unknown as {_handler:(c:unknown,a:unknown)=>Promise<boolean>})._handler;
    expect(await handler(ctx,{workerToken:token,experimentId:"experiment",guestOwnerId:"ownerB"})).toBe(false);
    expect(updates).toBe(0);
    expect(await handler(ctx,{workerToken:token,experimentId:"experiment",guestOwnerId:"ownerA"})).toBe(true);
    expect(await handler(ctx,{workerToken:token,experimentId:"experiment",operator:true})).toBe(true);
    expect(updates).toBe(2);
  });
});
