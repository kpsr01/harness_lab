import { NextResponse } from "next/server";
import { cancelRunningExperiment } from "@/lib/worker/experiment-worker";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const cancelled = cancelRunningExperiment(id);
  return NextResponse.json({ experimentId: id, cancelled });
}
