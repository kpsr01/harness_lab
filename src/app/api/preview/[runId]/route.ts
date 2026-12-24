import { ConvexHttpClient } from "convex/browser";
import { NextResponse } from "next/server";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { buildLivePreviewSrcDoc } from "@/lib/preview/render-html";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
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
    });

    if (!snap || !snap.uiSnapshotJson) {
      return new NextResponse(
        "<!doctype html><html><body><p>Preview not ready yet.</p></body></html>",
        { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } },
      );
    }

    const parsed = JSON.parse(snap.uiSnapshotJson) as {
      taskSlug?: string;
      files?: Record<string, string>;
    };

    const html =
      buildLivePreviewSrcDoc(parsed.taskSlug ?? snap.taskSlug, parsed.files) ??
      "<!doctype html><html><body><p>No HTML preview for this task.</p></body></html>";

    return new NextResponse(html, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store, max-age=0",
      },
    });
  } catch (err) {
    return new NextResponse(
      `Preview error: ${err instanceof Error ? err.message : String(err)}`,
      { status: 400 },
    );
  }
}
