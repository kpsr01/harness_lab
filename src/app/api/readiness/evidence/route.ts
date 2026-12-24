import { NextResponse } from "next/server";
import { auditPartnerReadiness } from "@/lib/partners/readiness-audit";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ partners: await auditPartnerReadiness() });
}
