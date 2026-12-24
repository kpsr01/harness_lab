import { NextResponse } from "next/server";
import { exportHarnessAsRunnableCode } from "@/lib/export/harness-exporter";
import { boundedJson, isSameOrigin } from "@/lib/security/operator-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({error: "Cross-origin request not allowed."}, {status: 403});
  try {
    const body = await boundedJson(request, 40_000);
    if (!body || typeof body !== "object" || !("harness" in body)) {
      return NextResponse.json({ error: "harness config is required." }, { status: 400 });
    }
    const bundle = exportHarnessAsRunnableCode(body.harness);
    return NextResponse.json(bundle, {headers: {"Cache-Control": "no-store"}});
  } catch (err) {
    // Validator messages are safe; do not echo source text or system paths from
    // an esbuild error. Keep execution-free public export bounded and read-only.
    const message = err instanceof Error && !("errors" in err) ? err.message.slice(0, 240) : "Unable to bundle the current harness runtime.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
