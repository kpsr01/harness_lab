import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const workspace=process.argv[2];
if (!workspace) process.exit(2);
const checks=[];
async function check(id,name,category,fn) {
 const t=Date.now();try{await fn();checks.push({id,name,category,passed:true,durationMs:Date.now()-t,detail:"Passed"})}
 catch(err){checks.push({id,name,category,passed:false,durationMs:Date.now()-t,detail:String(err?.message||err)})}
}
const load=relative=>import(pathToFileURL(path.join(workspace,relative)));
const {resolveConfig}=await load("packages/config/src/index.mjs");
const {showConfig}=await load("packages/cli/src/show-config.mjs");
const {createPlan}=await load("packages/runner/src/plan.mjs");
const {previewOptions}=await load("packages/devserver/src/options.mjs");
function fixture(){return {
 defaults:{runtime:{port:8080,timeoutMs:500},deploy:{regions:["us-east","eu-west"],dryRun:true},server:{port:3000,host:"localhost"},telemetry:{enabled:true,endpoint:"a"},x:{a:1,b:2}},
 settings:{runtime:{timeoutMs:700},server:{port:4000}},
 profiles:{base:{settings:{runtime:{port:90},deploy:{regions:["ap-south"]},x:{a:3}}},mid:{extends:"base",settings:{server:{host:"staging"},telemetry:{enabled:false}}},prod:{extends:"mid",settings:{runtime:{timeoutMs:0},deploy:{dryRun:false},telemetry:{endpoint:""},x:{b:null}}}}
}}
await check("defaults","Deep merging inherits omitted nested values","functional",()=>{
 const c=resolveConfig(fixture());assert.deepEqual(c.runtime,{port:8080,timeoutMs:700});assert.deepEqual(c.server,{port:4000,host:"localhost"});
});
await check("ancestors","Oldest ancestor, parent, child precedence","functional",()=>{
 const c=resolveConfig(fixture(),"prod");assert.deepEqual(c.runtime,{port:90,timeoutMs:0});assert.deepEqual(c.server,{port:4000,host:"staging"});assert.deepEqual(c.x,{a:3,b:null});
});
await check("false-zero-null","Explicit falsy values survive inheritance","regression",()=>{
 const c=resolveConfig(fixture(),"prod");assert.equal(c.telemetry.enabled,false);assert.equal(c.deploy.dryRun,false);assert.equal(c.runtime.timeoutMs,0);assert.equal(c.telemetry.endpoint,"");assert.equal(c.x.b,null);
});
await check("arrays","Array overrides replace rather than append","regression",()=>{
 const p=fixture();assert.deepEqual(resolveConfig(p,"prod").deploy.regions,["ap-south"]);p.profiles.prod.settings.deploy.regions=[];assert.deepEqual(resolveConfig(p,"prod").deploy.regions,[]);
});
await check("missing","Unknown profiles/parents throw named errors","regression",()=>{
 const p=fixture();assert.throws(()=>resolveConfig(p,"missing"),/missing/);p.profiles.prod.extends="ghost";assert.throws(()=>resolveConfig(p,"prod"),/ghost/);
});
await check("cycles","Cyclic inheritance throws instead of hanging","regression",()=>{
 const p=fixture();p.profiles.base.extends="prod";assert.throws(()=>resolveConfig(p,"prod"),/cycle/i);
});
await check("isolation","Inputs and independent resolution results never share mutable references","regression",()=>{
 const p=fixture(),before=JSON.stringify(p),a=resolveConfig(p,"prod"),b=resolveConfig(p,"prod");a.deploy.regions.push("other");a.server.host="other";assert.equal(JSON.stringify(p),before);assert.deepEqual(b.deploy.regions,["ap-south"]);assert.equal(b.server.host,"staging");
});
await check("callers","CLI, deployment plan and local preview agree","functional",()=>{
 const p=fixture();assert.deepEqual(showConfig(p,"prod"),resolveConfig(p,"prod"));assert.deepEqual(createPlan(p,"prod"),{port:90,timeoutMs:0,regions:["ap-south"],dryRun:false,telemetry:false});assert.deepEqual(previewOptions(p,"prod"),{port:4000,host:"staging",telemetry:false});
});
await check("object-replace","Object/scalar/null transitions work both directions","functional",()=>{
 const p={defaults:{one:{a:1},two:null,three:"s"},settings:{one:false,two:{b:2},three:{x:3}}};assert.deepEqual(resolveConfig(p),{one:false,two:{b:2},three:{x:3}});
 const chain={defaults:{db:{host:"old",port:2}},profiles:{reset:{settings:{db:null}},recreate:{extends:"reset",settings:{db:{host:"new"}}}}};
 assert.deepEqual(resolveConfig(chain,"recreate"),{db:{host:"new"}});
});
await check("unsafe-keys","Unsafe property names ignored recursively, including objects in arrays","security",()=>{
 const p=JSON.parse('{"defaults":{"__proto__":{"polluted":true},"safe":{"constructor":{"bad":1},"ok":1},"arr":[{"prototype":{"bad":2},"good":3}]}}');
 const c=resolveConfig(p);assert.equal(Object.hasOwn(c,"__proto__"),false);assert.deepEqual(c.safe,{ok:1});assert.deepEqual(c.arr,[{good:3}]);assert.equal({}.polluted,undefined);
});
const passedChecks=checks.filter(c=>c.passed).length,totalChecks=checks.length;
console.log(JSON.stringify({passed:passedChecks===totalChecks,score:Number((passedChecks/totalChecks).toFixed(2)),totalChecks,passedChecks,evaluatorVersion:"config-grader@1.0.0",summary:`${passedChecks}/${totalChecks} config resolution checks passed.`,checks}));
