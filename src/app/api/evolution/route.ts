import { NextResponse } from "next/server";
import { api } from "../../../../convex/_generated/api";
import { createWorkerConvexClient, getWorkerToken } from "@/lib/worker/convex-client";
import { boundedJson, isOperatorAuthenticated } from "@/lib/security/operator-session";
import { validateStudy } from "@/lib/evolution/launch";
import { redactSensitiveText } from "@/lib/partners/sentry";
import { trustedEvolutionOrigin } from "@/lib/evolution/trusted-origin";
import { guestOwnerId, requireRunner } from "@/lib/security/guest-session";
function owner(request:Request){
  if(isOperatorAuthenticated(request))return undefined;
  const guest=guestOwnerId(request);if(!guest)throw new Error("Visitor session required.");
  return guest;
}
export const dynamic="force-dynamic";
const headers={"Cache-Control":"no-store"};
export async function GET(request:Request){
  const denied=requireRunner(request);if(denied)return denied;
  try{return NextResponse.json({studies:await createWorkerConvexClient().query(api.evolution.list,{workerToken:getWorkerToken(),guestOwnerId:owner(request)})},{headers});}
  catch{return NextResponse.json({error:"Evolution studies unavailable."},{status:503,headers});}
}
export async function POST(request:Request){
  const denied=requireRunner(request);if(denied)return denied;
  try{
    const input=validateStudy(await boundedJson(request));
    const configured=trustedEvolutionOrigin(process.env.HARNESS_LAB_APP_ORIGIN, process.env.NEXT_PUBLIC_CONVEX_URL);
    if(!configured||!configured.startsWith("https://"))throw new Error("Evolution requires a trusted HTTPS app origin configured on both Next.js and Convex.");
    const convex=createWorkerConvexClient();
    const id=await convex.mutation(api.evolution.create,{...input,guestOwnerId:owner(request),appOrigin:new URL(configured).origin});
    const study=await convex.query(api.evolution.get,{studyId:id,workerToken:getWorkerToken(),guestOwnerId:owner(request)});
    return NextResponse.json({studyId:id,study},{status:202,headers});
  }catch(error){return NextResponse.json({error:redactSensitiveText(error instanceof Error?error.message:"Study launch failed.").slice(0,400)},{status:400,headers});}
}
