import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const workspace=process.argv[2];
if(!workspace)process.exit(2);
const checks=[];
async function check(id,name,category,fn){
 const t=Date.now();try{await fn();checks.push({id,name,category,passed:true,durationMs:Date.now()-t,detail:"Passed"})}
 catch(err){checks.push({id,name,category,passed:false,durationMs:Date.now()-t,detail:String(err?.message||err)})}
}
const {createQueue}=await import(pathToFileURL(path.join(workspace,"src/queue.mjs")));
function fixture(maxAttempts=3){
 let at=100;const q=createQueue({now:()=>at,leaseMs:50,maxAttempts});
 return {q,advance:n=>{at+=n}};
}
await check("happy","Duplicate IDs cannot overwrite a queued job; claim/complete still works","functional",()=>{
 const {q}=fixture();assert.equal(q.enqueue("a",{x:1}),true);assert.equal(q.enqueue("a",{x:2}),false);
 const a=q.claim("w");assert.deepEqual(a.payload,{x:1});assert.equal(a.attempts,1);assert.equal(a.expiresAt,150);
 assert.equal(q.complete("a",a.token),true);assert.equal(q.get("a").status,"completed");assert.equal(q.claim("w"),null);
});
await check("recover","Expired lease recovered at exact timestamp, by same or different worker","regression",()=>{
 const {q,advance}=fixture();q.enqueue("a",{});const a=q.claim("w");advance(49);assert.equal(q.claim("w"),null);
 advance(1);const b=q.claim("w");assert.equal(b.id,"a");assert.equal(b.attempts,2);assert.notEqual(a.token,b.token);assert.equal(b.expiresAt,200);
});
await check("stale","Stale tokens cannot acknowledge a reclaimed job","security",()=>{
 const {q,advance}=fixture();q.enqueue("a",{});const a=q.claim("old");advance(50);const b=q.claim("new");
 assert.equal(q.complete("a",a.token),false);assert.equal(q.fail("a",a.token),false);assert.equal(q.get("a").status,"running");assert.equal(q.complete("a",b.token),true);
});
await check("expired","Expired token cannot finish or fail before another worker reclaims it","security",()=>{
 const {q,advance}=fixture();q.enqueue("a",{});const a=q.claim("w");advance(50);
 assert.equal(q.complete("a",a.token),false);assert.equal(q.fail("a",a.token),false);assert.equal(q.get("a").attempts,1);
});
await check("dead","Expired final attempt becomes dead; other jobs remain claimable","functional",()=>{
 const {q,advance}=fixture(2);q.enqueue("a",{});q.enqueue("b",{});q.claim("w");advance(50);assert.equal(q.claim("w").id,"a");advance(50);assert.equal(q.claim("w").id,"b");assert.equal(q.get("a").status,"dead");
});
await check("explicit-retry","Valid explicit fail requeues; exhausted fail marks dead","regression",()=>{
 const {q}=fixture(2);q.enqueue("a",{});let a=q.claim("w");assert.equal(q.fail("a",a.token),true);assert.equal(q.get("a").status,"queued");a=q.claim("w");assert.equal(a.attempts,2);assert.equal(q.fail("a",a.token),true);assert.equal(q.get("a").status,"dead");assert.equal(q.claim("w"),null);
});
await check("payload","Enqueue, claim, get payloads are isolated from caller mutation","regression",()=>{
 const {q}=fixture();const input={nested:{n:9}};q.enqueue("a",input);input.nested.n=10;const a=q.claim("w");assert.equal(a.payload.nested.n,9);a.payload.nested.n=11;const s=q.get("a");s.payload.nested.n=12;s.status="dead";assert.equal(q.get("a").payload.nested.n,9);assert.equal(q.get("a").status,"running");
});
await check("wrong-token","Unknown and wrong tokens rejected for both operations","security",()=>{
 const {q}=fixture();q.enqueue("a",{});q.claim("w");assert.equal(q.complete("a","wrong"),false);assert.equal(q.fail("a","wrong"),false);assert.equal(q.complete("unknown","wrong"),false);assert.equal(q.fail("unknown","wrong"),false);assert.equal(q.get("unknown"),null);assert.equal(q.get("a").status,"running");
});
const passedChecks=checks.filter(c=>c.passed).length,totalChecks=checks.length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:Number((passedChecks/totalChecks).toFixed(2)),totalChecks,passedChecks,evaluatorVersion:"queue-grader@1.0.0",summary:`${passedChecks}/${totalChecks} queue recovery checks passed.`,checks}));
