import { NextResponse } from "next/server";
import { api } from "../../../../../convex/_generated/api";
import { ConvexHttpClient } from "convex/browser";
export const dynamic="force-dynamic";
export async function GET(){
  try{
    const url=process.env.NEXT_PUBLIC_CONVEX_URL;if(!url)throw new Error("Convex unavailable.");
    return NextResponse.json({studies:await new ConvexHttpClient(url).query(api.evolution.publicList,{})},{headers:{"Cache-Control":"no-store"}});
  }catch{return NextResponse.json({error:"Public study summaries unavailable."},{status:503});}
}
