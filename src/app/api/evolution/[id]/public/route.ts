import { NextResponse } from "next/server";
import { api } from "../../../../../../convex/_generated/api";
import type { Id } from "../../../../../../convex/_generated/dataModel";
import { ConvexHttpClient } from "convex/browser";
export const dynamic="force-dynamic";
export async function GET(_request:Request,context:{params:Promise<{id:string}>}){
  const {id}=await context.params;
  try{
    const url=process.env.NEXT_PUBLIC_CONVEX_URL;if(!url)throw new Error("Convex unavailable.");
    const study=await new ConvexHttpClient(url).query(api.evolution.publicStudy,{studyId:id as Id<"evolutionStudies">});
    return NextResponse.json(study?{study}:{error:"Study not published."},{status:study?200:404,headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"Study unavailable."},{status:404});}
}
