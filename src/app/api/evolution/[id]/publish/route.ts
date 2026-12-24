import { NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient,getWorkerToken } from "@/lib/worker/convex-client";
import { boundedJson, isOperatorAuthenticated } from "@/lib/security/operator-session";
import { guestOwnerId, requireRunner } from "@/lib/security/guest-session";
function owner(request:Request){
  if(isOperatorAuthenticated(request))return undefined;
  const guest=guestOwnerId(request);if(!guest)throw new Error("Visitor session required.");
  return guest;
}
export const dynamic="force-dynamic";
export async function POST(request:Request,context:{params:Promise<{id:string}>}){
  const denied=requireRunner(request);if(denied)return denied;
  const {id}=await context.params;const studyId=id as Id<"evolutionStudies">;
  try{
    const body=await boundedJson(request,1000) as {authorize?:boolean};
    if(body?.authorize!==true)throw new Error("Explicit publication authorization required.");
    const convex=createWorkerConvexClient();
    await convex.mutation(api.evolution.publish,{studyId,guestOwnerId:owner(request)});
    return NextResponse.json({study:await convex.query(api.evolution.get,{studyId,workerToken:getWorkerToken(),guestOwnerId:owner(request)})},{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"Only an explicitly approved, completed study can be published."},{status:400});}
}
