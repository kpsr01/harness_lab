import { v } from "convex/values";
import { mutation, query, internalMutation, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { requireWorkerToken, workerTokenArg } from "./workerAuth";
import { chooseNextModule, decidePair, scoreOf } from "../src/lib/evolution/policy";
import { trustedEvolutionOrigin } from "../src/lib/evolution/trusted-origin";
import type { Doc, Id } from "./_generated/dataModel";

const task = v.object({ slug:v.string(), snapshotHash:v.string(), baseCommit:v.string(), evaluatorVersion:v.string(),
  evaluatorHash:v.string(), instructionsHash:v.string(), fingerprint:v.string() });
const terminal = (status:string) => ["completed","failed","cancelled"].includes(status);
const active = (status:string) => !terminal(status);
type Study = Doc<"evolutionStudies">;
type Trial = Study["trials"][number];

function present(study:Study) {
  const {baselineJson, championJson, guestOwnerId:_owner,appOrigin: _origin, ...rest} = study;
  return {...rest, baseline: JSON.parse(baselineJson), champion: JSON.parse(championJson),
    trials: study.trials.map(({baselineJson:_baseline,candidateJson:_candidate,dispatchDeadline:_deadline,...trial})=>trial)};
}

export const create = mutation({
  args:{ workerToken:workerTokenArg, guestOwnerId:v.optional(v.string()), baselineJson:v.string(), initialFingerprint:v.string(), runtimeFingerprint:v.string(), training:task, holdout:task,
    modules:v.array(v.string()),rounds:v.number(),budgetUsd:v.number(),pairReserveUsd:v.number(),
    objective:v.union(v.literal("correctness"),v.literal("cost"),v.literal("latency")),appOrigin:v.string() },
  handler: async(ctx,args)=>{
    requireWorkerToken(args.workerToken);
    if (!Number.isInteger(args.rounds)||args.rounds<1||args.rounds>5||args.rounds>args.modules.length||
        args.modules.length>5||new Set(args.modules).size!==args.modules.length||args.training.slug===args.holdout.slug||args.training.slug==="queue-recovery-holdout"||
        args.budgetUsd<0.04||args.budgetUsd>15||args.pairReserveUsd<0.02||
        (args.rounds+1)*args.pairReserveUsd>args.budgetUsd+1e-8) throw new Error("Invalid study limits.");
    const configuredOrigin=trustedEvolutionOrigin(process.env.HARNESS_LAB_APP_ORIGIN, process.env.CONVEX_CLOUD_URL);
    // The callback destination is preconfigured in both environments; a caller cannot redirect the worker secret.
    if(!configuredOrigin||new URL(configuredOrigin).origin!==args.appOrigin||!args.appOrigin.startsWith("https://"))
      throw new Error("Evolution callback origin is not configured consistently in Convex and Next.js.");
    const busy = [...await ctx.db.query("evolutionStudies").withIndex("by_status",q=>q.eq("status","queued")).take(1),
      ...await ctx.db.query("evolutionStudies").withIndex("by_status",q=>q.eq("status","running")).take(1)];
    if(busy.length) throw new Error("Only one active Evolution study is allowed.");
    const now=Date.now();
    const {workerToken:_token,...input}=args;
    const id=await ctx.db.insert("evolutionStudies",{...input, championJson:args.baselineJson, championFingerprint:args.initialFingerprint,
      status:"queued",trainingTaskSlug:args.training.slug,holdoutTaskSlug:args.holdout.slug,
      reservedUsd:0, trials:[], sandboxBackend:"daytona", createdAt:now,updatedAt:now});
    await ctx.scheduler.runAfter(0,internal.evolution.tick,{studyId:id});
    return id;
  }
});

export const get = query({
  args:{workerToken:workerTokenArg,studyId:v.id("evolutionStudies"),guestOwnerId:v.optional(v.string())},
  handler:async(ctx,args)=>{ requireWorkerToken(args.workerToken);
    const study=await ctx.db.get("evolutionStudies",args.studyId);
    return study&&(!args.guestOwnerId||study.guestOwnerId===args.guestOwnerId)?present(study):null;
  }
});
export const list = query({
  args:{workerToken:workerTokenArg,guestOwnerId:v.optional(v.string())},
  handler:async(ctx,args)=>{ requireWorkerToken(args.workerToken);
    const studies=args.guestOwnerId
      ?await ctx.db.query("evolutionStudies").withIndex("by_guest_createdAt",q=>q.eq("guestOwnerId",args.guestOwnerId)).order("desc").take(20)
      :await ctx.db.query("evolutionStudies").withIndex("by_createdAt").order("desc").take(20);
    return studies.map(present);
  }
});

// Only the scheduled authenticated worker can claim the reserved trial once.
export const claim = mutation({
  args:{workerToken:workerTokenArg,studyId:v.id("evolutionStudies"),index:v.number(),
    baselineJson:v.string(),candidateJson:v.string(),incumbentFingerprint:v.string(),candidateFingerprint:v.string(),taskFingerprint:v.string()},
  handler:async(ctx,args)=>{
    requireWorkerToken(args.workerToken);
    const study=await ctx.db.get("evolutionStudies",args.studyId);
    const trial=study?.trials[args.index];
    if(!study||!active(study.status)||args.index!==study.trials.length-1||trial?.status!=="reserved"||trial.startedAt||
        Date.now()>=trial.dispatchDeadline||trial.incumbentFingerprint!==args.incumbentFingerprint||
        trial.taskFingerprint!==args.taskFingerprint||args.baselineJson!==(trial.kind==="training"?study.championJson:study.baselineJson)) return false;
    const trials=[...study.trials];
    trials[args.index]={...trial, baselineJson:args.baselineJson,candidateJson:args.candidateJson,candidateFingerprint:args.candidateFingerprint,startedAt:Date.now()};
    await ctx.db.patch("evolutionStudies",study._id,{trials,updatedAt:Date.now()});
    return true;
  }
});
export const failLaunch = mutation({
  args:{workerToken:workerTokenArg,studyId:v.id("evolutionStudies"),index:v.number(),reason:v.string(),claimed:v.boolean()},
  handler:async(ctx,args)=>{
    requireWorkerToken(args.workerToken);
    const study=await ctx.db.get("evolutionStudies",args.studyId);
    const trial=study?.trials[args.index];
    if(!study||!active(study.status)||args.index!==study.trials.length-1||trial?.status!=="reserved"||trial.experimentId||Boolean(trial.startedAt)!==args.claimed) return;
    const trials=[...study.trials]; trials[args.index]={...trial,status:"failed",decision:"inconclusive",reason:args.reason.slice(0,300),completedAt:Date.now()};
    await ctx.db.patch("evolutionStudies",study._id,{status:"failed",error:args.reason.slice(0,300),trials,updatedAt:Date.now()});
  }
});
export const cancel = mutation({
  args:{workerToken:workerTokenArg,studyId:v.id("evolutionStudies"),guestOwnerId:v.optional(v.string())},
  handler:async(ctx,args)=>{
    requireWorkerToken(args.workerToken);
    const study=await ctx.db.get("evolutionStudies",args.studyId);
    if(!study||!active(study.status)||(args.guestOwnerId&&study.guestOwnerId!==args.guestOwnerId)) return false;
    const trials=[...study.trials], trial=trials[trials.length-1];
    if(trial && !terminal(trial.status)){
      trials[trials.length-1]={...trial,status:"cancelled",completedAt:Date.now(),reason:"Operator cancelled the study."};
      if(trial.experimentId){const exp=await ctx.db.get("experiments",trial.experimentId);
        if(exp&&!terminal(exp.status)) await ctx.db.patch("experiments",exp._id,{cancelRequestedAt:Date.now()});}
    }
    await ctx.db.patch("evolutionStudies",study._id,{status:"cancelled",trials,updatedAt:Date.now()});
    return true;
  }
});

// One periodic durable transaction reconciles a pair or reserves exactly one next pair.
// A lost dispatch fails closed; retries must never create duplicate paid experiments.
export const tick = internalMutation({
  args:{studyId:v.id("evolutionStudies")},
  handler:async(ctx,{studyId})=>{
    const study=await ctx.db.get("evolutionStudies",studyId);
    if(!study||!active(study.status)) return;
    const now=Date.now(), trials=[...study.trials];
    const trial=trials[trials.length-1];
    let championJson=study.championJson, championFingerprint=study.championFingerprint;
    if(trial&&!terminal(trial.status)){
      if(!trial.experimentId){
        if(now<trial.dispatchDeadline){await ctx.scheduler.runAfter(10_000,internal.evolution.tick,{studyId}); return;}
        trials[trials.length-1]={...trial,status:"failed",decision:"inconclusive",reason:"Dispatch expired before experiment was attached; no retry authorized.",completedAt:now};
        await ctx.db.patch("evolutionStudies",studyId,{status:"failed",error:"Worker dispatch expired.",trials,updatedAt:now}); return;
      }
      const experiment=await ctx.db.get("experiments",trial.experimentId);
      if(experiment&&!terminal(experiment.status)){
        await ctx.scheduler.runAfter(12_000,internal.evolution.tick,{studyId}); return;
      }
      const lanes=await ctx.db.query("runs").withIndex("by_experiment",q=>q.eq("experimentId",trial.experimentId!)).take(4);
      const baseline=lanes.find(r=>r.role==="baseline")??null, variant=lanes.find(r=>r.role==="challenger")??null;
      const frozen=trial.kind==="training"?study.training:study.holdout;
      const result=experiment?.status==="completed" && experiment.snapshotHash===frozen.snapshotHash && experiment.evaluatorVersion===frozen.evaluatorVersion && experiment.baseCommit===frozen.baseCommit
        ? decidePair(baseline,variant,study.objective,trial.kind,frozen.evaluatorVersion)
        : {decision:"inconclusive" as const,reason:"Experiment failed or frozen task did not match."};
      const baselineScore=scoreOf(baseline),variantScore=scoreOf(variant);
      const cap=study.pairReserveUsd/2;
      const over=(baselineScore.costUsd!==null&&baselineScore.costUsd>cap+1e-8)||(variantScore.costUsd!==null&&variantScore.costUsd>cap+1e-8);
      const missingCost=baselineScore.costUsd===null||variantScore.costUsd===null;
      const final=missingCost?{decision:"inconclusive" as const,reason:"Model cost telemetry is incomplete; stopped before reserving any more paid runs."}:over?{decision:"inconclusive" as const,reason:"Reported model cost exceeded its reserved lane cap; stopped before any further paid runs."}:result;
      const finished:Trial={...trial,status:final.decision==="inconclusive"?"failed":"completed",...final,completedAt:now,baseline:baselineScore,variant:variantScore};
      trials[trials.length-1]=finished;
      if(final.decision==="inconclusive"){
        await ctx.db.patch("evolutionStudies",studyId,{status:"failed",error:final.reason,trials,updatedAt:now}); return;
      }
      if(trial.kind==="training" && final.decision==="accepted" && trial.candidateJson && trial.candidateFingerprint){
        championJson=trial.candidateJson;championFingerprint=trial.candidateFingerprint;
      }
      if(trial.kind==="holdout"){
        if(study.championFingerprint===study.initialFingerprint) trials[trials.length-1]={...finished,decision:"unchanged",reason:"No training module was accepted; identical holdout configurations are a control, not evidence of improvement."};
        // A train winner is not necessarily a validated recommendation. Retain its lineage; do not silently promote it on a failed holdout.
        await ctx.db.patch("evolutionStudies",studyId,{status:"completed",trials,championJson,championFingerprint,updatedAt:now});return;
      }
    }
    const index=trials.length,kind=index<study.rounds?"training":"holdout";
    if(index>study.rounds||study.reservedUsd+study.pairReserveUsd>study.budgetUsd+1e-8){
      await ctx.db.patch("evolutionStudies",studyId,{status:"failed",error:"Study reservation budget exhausted.",trials,championJson,championFingerprint,updatedAt:now});return;
    }
    const frozen=kind==="training"?study.training:study.holdout;
    const previous=trials[trials.length-1];
    const proposal=kind==="training"?chooseNextModule(study.modules,trials.flatMap(t=>t.module?[t.module]:[]),
      previous?(previous.decision==="accepted"?previous.variant:previous.baseline):undefined):undefined;
    trials.push({kind,module:proposal?.module,proposalReason:proposal?.reason,status:"reserved",taskFingerprint:frozen.fingerprint,
      incumbentFingerprint:kind==="training"?championFingerprint:study.initialFingerprint,dispatchDeadline:now+90_000});
    await ctx.db.patch("evolutionStudies",studyId,{status:"running",trials,championJson,championFingerprint,
      reservedUsd:Number((study.reservedUsd+study.pairReserveUsd).toFixed(6)),updatedAt:now});
    await ctx.scheduler.runAfter(0,internal.evolution.dispatch,{studyId,index,appOrigin:study.appOrigin});
    await ctx.scheduler.runAfter(15_000,internal.evolution.tick,{studyId});
  }
});
export const dispatch = internalAction({
  args:{studyId:v.id("evolutionStudies"),index:v.number(),appOrigin:v.string()},
  handler:async(_ctx,args):Promise<void>=>{
    const token=process.env.HARNESS_LAB_WORKER_TOKEN?.trim(), origin=trustedEvolutionOrigin(process.env.HARNESS_LAB_APP_ORIGIN, process.env.CONVEX_CLOUD_URL);
    if(!token||token.length<32||!origin||new URL(origin).origin!==args.appOrigin) return;
    // No redirects: a moved deployment cannot receive the worker token.
    await fetch(args.appOrigin+"/api/evolution/"+args.studyId+"/advance",{method:"POST",redirect:"error",
      headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({index:args.index})});
  }
});


// Public projection intentionally excludes prompts/configs, identifiers for private
// experiment records, worker capabilities, raw errors and deploy origin.
function publicProjection(study:Study){
  const config=(json:string)=>{
    const c=JSON.parse(json);
    return {model:{provider:c.model.provider,modelId:c.model.modelId},enabledModules:c.enabledModules};
  };
  const { _id,status,trainingTaskSlug,holdoutTaskSlug,modules,rounds,budgetUsd,reservedUsd,objective,createdAt,updatedAt,publishedAt }=study;
  return {_id,status,trainingTaskSlug,holdoutTaskSlug,modules,rounds,budgetUsd,reservedUsd,objective,createdAt,updatedAt,publishedAt,
    baseline:config(study.baselineJson),champion:config(study.championJson),trials:study.trials.map(t=>({
      kind:t.kind,module:t.module,proposalReason:t.proposalReason,status:t.status,decision:t.decision,reason:t.reason,
      baseline:t.baseline,variant:t.variant,taskFingerprint:t.taskFingerprint,
    }))};
}
export const publish=mutation({
  args:{workerToken:workerTokenArg,studyId:v.id("evolutionStudies"),guestOwnerId:v.optional(v.string())},
  handler:async(ctx,args)=>{
    requireWorkerToken(args.workerToken);
    const study=await ctx.db.get("evolutionStudies",args.studyId);
    if(!study||(args.guestOwnerId&&study.guestOwnerId!==args.guestOwnerId)||study.status!=="completed"||study.trials.length!==study.rounds+1||study.trials.some(t=>t.status!=="completed"))
      throw new Error("Only a completed seeded study with complete paired measurements can be published.");
    if(!study.publishedAt) await ctx.db.patch("evolutionStudies",study._id,{publishedAt:Date.now()});
    return true;
  }
});
export const publicStudy=query({
  args:{studyId:v.id("evolutionStudies")},
  handler:async(ctx,{studyId})=>{
    const study=await ctx.db.get("evolutionStudies",studyId);
    return study?.publishedAt&&study.status==="completed"?publicProjection(study):null;
  }
});
export const publicList=query({
  args:{},
  handler:async(ctx)=>{
    const studies=await ctx.db.query("evolutionStudies").withIndex("by_publishedAt",q=>q.gt("publishedAt",0)).order("desc").take(12);
    return studies.filter(s=>s.publishedAt&&s.status==="completed").map(publicProjection);
  }
});

// Expose only configuration readiness, not credentials or callback responses.
export const callbackReadiness=query({args:{},handler:async()=>({ready:Boolean(trustedEvolutionOrigin(process.env.HARNESS_LAB_APP_ORIGIN, process.env.CONVEX_CLOUD_URL)&& (process.env.HARNESS_LAB_WORKER_TOKEN?.trim().length??0)>=32)})});
