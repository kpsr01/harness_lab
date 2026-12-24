import { ConvexHttpClient } from "convex/browser";
import { NextResponse } from "next/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { buildLivePreviewSrcDoc } from "@/lib/preview/render-html";
import { PREVIEW_HEADERS, applyPreviewCsp } from "@/lib/security/preview-csp";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string }> },
) {
  const { runId } = await context.params;
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!convexUrl) {
    return new NextResponse("Convex URL not configured", { status: 500 });
  }

  try {
    const convex = new ConvexHttpClient(convexUrl);
    const snap = await convex.query(api.experiments.getRunPreviewSnapshot, {
      runId: runId as Id<"runs">,
      previewToken: new URL(request.url).searchParams.get("previewToken") ?? undefined,
    });

    if (!snap || !snap.uiSnapshotJson) {
      return new NextResponse(
        "<!doctype html><html><body><p>Preview not ready yet.</p></body></html>",
        { status: 404, headers: PREVIEW_HEADERS },
      );
    }

    const parsed = JSON.parse(snap.uiSnapshotJson) as {
      taskSlug?: string;
      files?: Record<string, string>;
    };

    const html =
      buildLivePreviewSrcDoc(parsed.taskSlug ?? snap.taskSlug, parsed.files) ??
      "<!doctype html><html><body><p>No HTML preview for this task.</p></body></html>";

    return new NextResponse(applyPreviewCsp(html), { status: 200, headers: PREVIEW_HEADERS });
  } catch {
    return new NextResponse("Preview unavailable.", { status: 400, headers: PREVIEW_HEADERS });
  }
}
