import { NextResponse } from "next/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { createWorkerConvexClient,getWorkerToken } from "@/lib/worker/convex-client";
import { isOperatorAuthenticated } from "@/lib/security/operator-session";
import { guestOwnerId, requireRunner } from "@/lib/security/guest-session";
function owner(request:Request){
  if(isOperatorAuthenticated(request))return undefined;
  const guest=guestOwnerId(request);if(!guest)throw new Error("Visitor session required.");
  return guest;
}
export const dynamic="force-dynamic";
export async function GET(request:Request,context:{params:Promise<{id:string}>}){
  const denied=requireRunner(request);if(denied)return denied;
  const {id}=await context.params;
  const headers={"Cache-Control":"no-store"};
  try{
    const study=await createWorkerConvexClient().query(api.evolution.get,{studyId:id as Id<"evolutionStudies">,workerToken:getWorkerToken(),guestOwnerId:owner(request)});
    return NextResponse.json(study?{study}:{error:"Study not found."},{status:study?200:404,headers});
  }catch{return NextResponse.json({error:"Could not read study."},{status:400,headers});}
}
