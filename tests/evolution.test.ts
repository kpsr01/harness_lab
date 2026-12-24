import { afterEach,describe,expect,it,vi } from "vitest";
import { chooseNextModule,decidePair,scoreOf,type Observation } from "../src/lib/evolution/policy";
import { fingerprint } from "../src/lib/evolution/fingerprint";
import { create,claim,tick,cancel,publish,publicStudy,get,list } from "../convex/evolution";
import type { EvaluationResult,RunMetrics } from "../src/lib/types/harness";

function observation(passed:boolean[],cost=.04,elapsed=1000):Observation{
  const metrics:RunMetrics={elapsedMs:elapsed,modelCalls:7,toolCalls:9,inputTokens:11000,outputTokens:50,cachedTokens:null,reasoningTokens:null,estimatedCostUsd:cost};
  const evaluation:EvaluationResult={passed:passed.every(Boolean),score:passed.filter(Boolean).length/passed.length,totalChecks:passed.length,
    passedChecks:passed.filter(Boolean).length,evaluatorVersion:"frozen@1",summary:"fixture",
    checks:passed.map((pass,i)=>({id:"check"+i,name:"Check "+i,category:"functional",passed:pass,durationMs:1,detail:"fixture"}))};
  return {status:"completed",evaluation,metrics};
}
describe("Evolution decision policy",()=>{
  it("prioritizes correctness, even if cost is higher",()=>expect(decidePair(observation([true,false],.02),observation([true,true],.08),"cost","training","frozen@1").decision).toBe("accepted"));
  it("rejects any individually regressed check",()=>expect(decidePair(observation([true,false,false]),observation([false,true,true]),"correctness","training","frozen@1").decision).toBe("rejected"));
  it("requires a comparable independent grader",()=>{
    const run=observation([true,true]);run.evaluation!.checks[0].id="grader-error";
    expect(decidePair(observation([true,true]),run,"cost","training","frozen@1").decision).toBe("inconclusive");
    expect(decidePair(null,run,"correctness","training","frozen@1").decision).toBe("inconclusive");
  });
  it("retains incumbent on noise-sized changes",()=>{
    expect(decidePair(observation([true],.1),observation([true],.095),"cost","training","frozen@1").decision).toBe("rejected");
    expect(decidePair(observation([true],.1),observation([true],.087),"cost","training","frozen@1").decision).toBe("accepted");
    expect(decidePair(observation([true],.1),observation([true],.12),"cost","holdout","frozen@1").decision).toBe("regressed");
  });
  it("selects untried approved modules using evidence",()=>{
    expect(chooseNextModule(["parallel_tools","verification_loop"],[],scoreOf(observation([true,false]))).module).toBe("verification_loop");
    expect(chooseNextModule(["parallel_tools","verification_loop"],["verification_loop"],scoreOf(observation([true,false]))).module).toBe("parallel_tools");
  });
  it("canonical fingerprint ignores object order but detects changed data",()=>{
    expect(fingerprint({a:1,b:2})).toBe(fingerprint({b:2,a:1}));
    expect(fingerprint({a:1,b:2})).not.toBe(fingerprint({a:1,b:3}));
  });
});

// In-memory execution of registered mutation handlers. This verifies state
// transitions and reservation decisions, not distributed OCC or live scheduling.
type Row=Record<string,any>;
function memory(){
  const tables:Record<string,Map<string,Row>>={evolutionStudies:new Map(),experiments:new Map(),runs:new Map()};
  let seq=0;const schedules:any[]=[];
  const ctx={db:{
    async get(table:string,id:string){return tables[table].get(id)??null;},
    async insert(table:string,row:Row){const id=table+":"+(++seq);tables[table].set(id,{...row,_id:id});return id;},
    async patch(table:string,id:string,patch:Row){Object.assign(tables[table].get(id)!,patch);},
    query(table:string){return {withIndex(_index:string,callback?:(q:any)=>unknown){
      let filter:((row:Row)=>boolean)|undefined;
      callback?.({eq(key:string,value:unknown){filter=row=>row[key]===value;return this;}});
      const take=async(n:number)=>[...tables[table].values()].filter(row=>!filter||filter(row)).slice(0,n);return {take,order:()=>({take})};
    }};}
  },scheduler:{async runAfter(...args:any[]){schedules.push(args);}}};
  return {ctx,tables,schedules};
}
const token="t".repeat(40);
const frozen=(slug:string)=>({slug,snapshotHash:"snapshot",baseCommit:"base",evaluatorVersion:"frozen@1",evaluatorHash:"grader",instructionsHash:"instructions",fingerprint:slug+"-hash"});
function handler(fn:unknown){return (fn as {_handler:(ctx:unknown,args:Row)=>Promise<any>})._handler;}
async function setup(guestOwnerId?:string){
  vi.stubEnv("HARNESS_LAB_WORKER_TOKEN",token);vi.stubEnv("HARNESS_LAB_APP_ORIGIN","https://example.test");
  const m=memory();
  const studyId=await handler(create)(m.ctx,{workerToken:token,guestOwnerId,baselineJson:JSON.stringify({name:"initial",systemPrompt:"private prompt",model:{provider:"openai",modelId:"test-model"},enabledModules:[]}),initialFingerprint:"initial",runtimeFingerprint:"runtime",
    training:frozen("train"),holdout:frozen("holdout"),modules:["code_search","verification_loop"],rounds:2,budgetUsd:.6,pairReserveUsd:.2,
    objective:"correctness",appOrigin:"https://example.test"});
  return {...m,studyId,study:()=>m.tables.evolutionStudies.get(studyId)!};
}
afterEach(()=>vi.unstubAllEnvs());
describe("Evolution durable mutation transitions",()=>{
  it("reserves one pair and rejects duplicate claim; cancellation stops future reservation",async()=>{
    const m=await setup();
    await handler(tick)(m.ctx,{studyId:m.studyId});
    expect(m.study().reservedUsd).toBe(.2);expect(m.study().trials).toHaveLength(1);
    const args={workerToken:token,studyId:m.studyId,index:0,baselineJson:m.study().baselineJson,candidateJson:'{"name":"candidate"}',incumbentFingerprint:"initial",candidateFingerprint:"candidate",taskFingerprint:"train-hash"};
    expect(await handler(claim)(m.ctx,args)).toBe(true);expect(await handler(claim)(m.ctx,args)).toBe(false);
    await handler(tick)(m.ctx,{studyId:m.studyId});expect(m.study().reservedUsd).toBe(.2);
    expect(await handler(cancel)(m.ctx,{studyId:m.studyId,workerToken:token})).toBe(true);
    await handler(tick)(m.ctx,{studyId:m.studyId});expect(m.study().status).toBe("cancelled");expect(m.study().trials).toHaveLength(1);
  });
  it("promotes independently graded winner, advances using evidence, and expires unattached dispatch",async()=>{
    const m=await setup();await handler(tick)(m.ctx,{studyId:m.studyId});
    const t=m.study().trials[0];Object.assign(t,{status:"running",experimentId:"experiment",candidateFingerprint:"candidate",candidateJson:'{"name":"candidate"}'});
    m.tables.experiments.set("experiment",{status:"completed",snapshotHash:"snapshot",baseCommit:"base",evaluatorVersion:"frozen@1"});
    m.tables.runs.set("baseline",{experimentId:"experiment",role:"baseline",...observation([true,false,false])});
    m.tables.runs.set("challenger",{experimentId:"experiment",role:"challenger",...observation([true,true,false])});
    await handler(tick)(m.ctx,{studyId:m.studyId});
    expect(m.study().championFingerprint).toBe("candidate");
    expect(m.study().trials[0].decision).toBe("accepted");
    expect(m.study().trials[1].module).toBe("verification_loop");
    expect(m.study().reservedUsd).toBe(.4);
    m.study().trials[1].dispatchDeadline=0;
    await handler(tick)(m.ctx,{studyId:m.studyId});
    expect(m.study().status).toBe("failed");expect(m.study().reservedUsd).toBe(.4);
  });
  it("keeps holdout sealed until training is finished and publishes only sanitized complete results",async()=>{
    const m=await setup();
    await handler(tick)(m.ctx,{studyId:m.studyId});
    const simulate=(index:number,baseline:Observation,variant:Observation)=>{
      const t=m.study().trials[index];
      const experimentId="experiment"+index;
      Object.assign(t,{status:"running",experimentId,readToken:"SECRET",candidateFingerprint:"candidate"+index,
        candidateJson:JSON.stringify({name:"candidate",systemPrompt:"private prompt",model:{provider:"openai",modelId:"test-model"},enabledModules:["code_search"]})});
      m.tables.experiments.set(experimentId,{status:"completed",snapshotHash:"snapshot",baseCommit:"base",evaluatorVersion:"frozen@1"});
      m.tables.runs.set("b"+index,{experimentId,role:"baseline",...baseline});
      m.tables.runs.set("c"+index,{experimentId,role:"challenger",...variant});
    };
    simulate(0,observation([false,false]),observation([true,false]));await handler(tick)(m.ctx,{studyId:m.studyId});
    simulate(1,observation([true,false]),observation([true,false]));await handler(tick)(m.ctx,{studyId:m.studyId});
    expect(m.study().trials[2].kind).toBe("holdout");
    expect(m.study().trials[2].incumbentFingerprint).toBe("initial");
    expect(m.study().reservedUsd).toBe(.6);
    expect(await handler(publicStudy)(m.ctx,{studyId:m.studyId})).toBeNull();
    simulate(2,observation([true,false]),observation([false,false]));await handler(tick)(m.ctx,{studyId:m.studyId});
    expect(m.study().status).toBe("completed");
    expect(m.study().trials[2].decision).toBe("regressed");
    expect(m.study().trials).toHaveLength(3);
    await handler(publish)(m.ctx,{studyId:m.studyId,workerToken:token});
    const publicResult=await handler(publicStudy)(m.ctx,{studyId:m.studyId});
    expect(publicResult.trials[2].decision).toBe("regressed");
    expect(JSON.stringify(publicResult)).not.toMatch(/SECRET|private prompt|experimentId|appOrigin/);
  });
  it("scopes visitor study reads and actions to the signed owner",async()=>{
    const m=await setup("owner-a");
    const ownerA={workerToken:token,studyId:m.studyId,guestOwnerId:"owner-a"};
    const ownerB={workerToken:token,studyId:m.studyId,guestOwnerId:"owner-b"};
    expect(await handler(get)(m.ctx,ownerB)).toBeNull();
    expect(await handler(list)(m.ctx,{workerToken:token,guestOwnerId:"owner-b"})).toEqual([]);
    const owned=await handler(get)(m.ctx,ownerA);
    expect(owned._id).toBe(m.studyId);expect(owned.guestOwnerId).toBeUndefined();
    expect((await handler(list)(m.ctx,{workerToken:token,guestOwnerId:"owner-a"})).length).toBe(1);
    expect(await handler(cancel)(m.ctx,ownerB)).toBe(false);
    await expect(handler(publish)(m.ctx,ownerB)).rejects.toThrow();
    expect(await handler(cancel)(m.ctx,ownerA)).toBe(true);
  });
  it("rejects untrusted callback origin and workers",async()=>{
    const m=await setup();
    await expect(handler(cancel)(m.ctx,{studyId:m.studyId,workerToken:"wrong"})).rejects.toThrow("Unauthorized");
  });
});
