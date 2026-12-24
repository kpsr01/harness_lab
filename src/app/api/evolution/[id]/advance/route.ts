import { timingSafeEqual } from "node:crypto";
import { after,NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient,getWorkerToken } from "@/lib/worker/convex-client";
import { boundedJson } from "@/lib/security/operator-session";
import { trustedEvolutionOrigin } from "@/lib/evolution/trusted-origin";
import { freezeTask,harnessFingerprint,runtimeFingerprint } from "@/lib/evolution/fingerprint";
import { proposeModule,validatePair } from "@/lib/evolution/launch";
import { getTaskBySlug } from "@/lib/challenges/catalog";
import type { HarnessConfig,ModuleId } from "@/lib/types/harness";
import { launchLiveExperiment } from "@/lib/worker/experiment-worker";
import { redactSensitiveText } from "@/lib/partners/sentry";
export const dynamic="force-dynamic";
export const maxDuration=300;
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  let expected:string;
  try{expected="Bearer "+getWorkerToken();}catch{return NextResponse.json({error:"Unavailable."},{status:503});}
  const provided=request.headers.get("Authorization")??"";
  if(Buffer.byteLength(provided)!==Buffer.byteLength(expected)||!timingSafeEqual(Buffer.from(provided),Buffer.from(expected)))
    return NextResponse.json({error:"Unauthorized."},{status:401});
  const {id}=await context.params;const studyId=id as Id<"evolutionStudies">;
  const convex=createWorkerConvexClient();let index=-1,claimed=false;
  try{
    const body=await boundedJson(request,1000) as {index?:number};
    if(!Number.isInteger(body?.index)||body!.index!<0)throw new Error("Invalid reservation index.");
    index=body.index!;
    const study=await convex.query(api.evolution.get,{studyId,workerToken:getWorkerToken()});
    const trial=study?.trials[index];
    if(!study||study.status!=="running"||trial?.status!=="reserved"||trial.startedAt||index!==study.trials.length-1)
      return NextResponse.json({skipped:true});
    if(runtimeFingerprint()!==study.runtimeFingerprint)throw new Error("Deployment runtime changed since authorization; study stops without another paid run.");
    const frozen=trial.kind==="training"?study.training:study.holdout;
    const task=getTaskBySlug(frozen.slug);
    if(!task||freezeTask(task).fingerprint!==frozen.fingerprint)throw new Error("Frozen task or grader changed since authorization.");
    const baseline=(trial.kind==="training"?study.champion:study.baseline) as HarnessConfig;
    const candidate=trial.kind==="training"?proposeModule(baseline,trial.module as ModuleId,index):study.champion as HarnessConfig;
    const input=validatePair(task.slug,baseline,candidate);
    if(harnessFingerprint(input.baseline)!==trial.incumbentFingerprint||harnessFingerprint(input.challenger)!==harnessFingerprint(candidate))
      throw new Error("Frozen harness changed after validation.");
    const appOrigin=trustedEvolutionOrigin(process.env.HARNESS_LAB_APP_ORIGIN, process.env.NEXT_PUBLIC_CONVEX_URL);
    if(!appOrigin)throw new Error("Evolution callback origin unavailable.");
    claimed=await convex.mutation(api.evolution.claim,{studyId,index,baselineJson:JSON.stringify(input.baseline),
      candidateJson:JSON.stringify(input.challenger),incumbentFingerprint:harnessFingerprint(input.baseline),
      candidateFingerprint:harnessFingerprint(input.challenger),taskFingerprint:frozen.fingerprint});
    if(!claimed)return NextResponse.json({skipped:true});
    const created=await launchLiveExperiment({...input,title:"Evolution · "+trial.kind+" "+(index+1),
      evolutionStudy:{studyId,index},appOrigin});
    after(async()=>{await created.runPromise;});
    return NextResponse.json({experimentId:created.experimentId},{status:202});
  }catch(error){
    const reason=redactSensitiveText(error instanceof Error?error.message:"Dispatch failed.").slice(0,300);
    // The mutation distinguishes preflight failure from an already claimed launch, so a stale dispatch cannot overwrite an in-flight worker.
    if(index>=0)await convex.mutation(api.evolution.failLaunch,{studyId,index,reason,claimed}).catch(()=>{});
    return NextResponse.json({error:reason},{status:400});
  }
}
