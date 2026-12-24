import { NextResponse } from "next/server";
import { boundedJson, requireOperator, isOperatorRequired } from "@/lib/security/operator-session";
import { importGitHubIssue } from "@/lib/partners/composio";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
export async function POST(request: Request) {
  // Local unrestricted mode must not implicitly unlock remote integrations.
  if (!isOperatorRequired()) return NextResponse.json({ error: "Operator sign-in must be configured." }, { status: 403, headers });
  const denied = requireOperator(request);
  if (denied) return denied;
  try {
    const input = await boundedJson(request, 2048) as { url?: unknown };
    if (!input || typeof input.url !== "string") return NextResponse.json({ error: "Issue URL required." }, { status: 400, headers });
    const issue = await importGitHubIssue(input.url);
    return NextResponse.json({ issue, source: "composio" }, { headers });
  } catch {
    // No credentials, provider errors, or issue body in logs/error responses.
    return NextResponse.json({ error: "Could not retrieve an allowlisted issue through Composio. Check the issue URL, integration setup and permissions." }, { status: 400, headers });
  }
}
