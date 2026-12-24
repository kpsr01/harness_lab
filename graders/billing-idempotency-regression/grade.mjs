import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

const workspace = process.argv[2];
if (!workspace) process.exit(2);
const checks = [];
async function check(id, name, category, fn) {
  const t = Date.now();
  try { await fn(); checks.push({ id, name, category, passed:true, durationMs:Date.now()-t, detail:"Passed" }); }
  catch (err) { checks.push({ id,name,category,passed:false,durationMs:Date.now()-t,detail:String(err?.message || err) }); }
}
const { createStore } = await import(pathToFileURL(path.join(workspace,"src/store.mjs")));
const { handleWebhook } = await import(pathToFileURL(path.join(workspace,"src/webhook.mjs")));
const e = (id, credits=10, accountId="a") => ({id,type:"invoice.paid",accountId,credits});
await check("first", "First delivery commits credit and event marker", "functional", async () => {
  const s=createStore({a:3}); assert.deepEqual(await handleWebhook(s,e("e-1")), {status:"applied"});
  assert.equal(s.balance("a"),13); assert.equal(s.processedCount(),1);
});
await check("retry", "Repeated event acknowledged without second grant", "regression", async () => {
  const s=createStore({a:0}); await handleWebhook(s,e("retry",7)); assert.deepEqual(await handleWebhook(s,e("retry",7)),{status:"duplicate"});
  assert.equal(s.balance("a"),7);
});
await check("concurrent", "12 simultaneous deliveries commit exactly once", "regression", async () => {
  const s=createStore({a:7}); const r=await Promise.all(Array.from({length:12},()=>handleWebhook(s,e("con",13))));
  assert.equal(r.filter(x=>x.status==="applied").length,1); assert.equal(r.filter(x=>x.status==="duplicate").length,11);
  assert.equal(s.balance("a"),20); assert.equal(s.processedCount(),1);
});
await check("separate", "Different concurrent event IDs are all credited", "functional", async () => {
  const s=createStore({a:0,b:50}); await Promise.all([handleWebhook(s,e("new-1",2)),handleWebhook(s,e("new-2",9)),handleWebhook(s,e("new-3",4,"b"))]);
  assert.equal(s.balance("a"),11); assert.equal(s.balance("b"),54); assert.equal(s.processedCount(),3);
});
await check("rollback", "Failed grant is retryable with no leaked marker", "regression", async () => {
  const s=createStore({a:1}); s.failNextGrant(); await assert.rejects(handleWebhook(s,e("failed",8)));
  assert.equal(s.balance("a"),1); assert.equal(s.hasProcessed("failed"),false);
  assert.deepEqual(await handleWebhook(s,e("failed",8)),{status:"applied"}); assert.equal(s.balance("a"),9);
});
await check("bad-event", "Invalid or unknown-account invoice changes no state", "security", async () => {
  const s=createStore({a:9}); for(const ev of [e("",4),e("bad",0),e("bad",1.2),e("bad",-3),e("bad",4,"missing")]) await assert.rejects(handleWebhook(s,ev));
  assert.equal(s.balance("a"),9); assert.equal(s.processedCount(),0);
});
await check("unsupported", "Unsupported event remains unprocessed", "regression", async () => {
  const s=createStore({a:12}); assert.deepEqual(await handleWebhook(s,{...e("ignored"),type:"invoice.opened"}),{status:"ignored"});
  assert.equal(s.balance("a"),12); assert.equal(s.processedCount(),0);
});
await check("isolation", "Dedupe state belongs to each repository", "regression", async () => {
 const a=createStore({a:0}),b=createStore({a:0}); await handleWebhook(a,e("same",6)); await handleWebhook(b,e("same",7));
 assert.equal(a.balance("a"),6); assert.equal(b.balance("a"),7);
});
const passedChecks=checks.filter(c=>c.passed).length,totalChecks=checks.length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:Number((passedChecks/totalChecks).toFixed(2)),totalChecks,passedChecks,evaluatorVersion:"billing-grader@1.0.0",summary:`${passedChecks}/${totalChecks} credit delivery checks passed.`,checks}));
