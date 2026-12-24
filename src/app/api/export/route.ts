import { NextResponse } from "next/server";
import { exportHarnessAsRunnableCode } from "@/lib/export/harness-exporter";
import type { HarnessConfig } from "@/lib/types/harness";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { harness?: HarnessConfig };
    if (!body.harness) {
      return NextResponse.json({ error: "harness config is required." }, { status: 400 });
    }
    const bundle = exportHarnessAsRunnableCode(body.harness);
    return NextResponse.json(bundle);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 },
    );
  }
}
