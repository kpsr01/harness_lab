import { after, NextResponse } from "next/server";
import { launchRecordedReplayExperiment } from "@/lib/replay/recorded-experiment";
import { captureRedactedError } from "@/lib/partners/sentry";
import type {
  HarnessConfig,
  MemoryMode,
  SandboxBackend,
} from "@/lib/types/harness";
import { launchLiveExperiment } from "@/lib/worker/experiment-worker";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      mode?: "live" | "replay";
      title?: string;
      taskSlug?: string;
      customTask?: {
        title: string;
        instructions: string;
        starterFileName?: string;
        starterFileContent?: string;
        verifyCommand?: string;
      };
      baseline?: HarnessConfig;
      challenger?: HarnessConfig;
      sandboxBackend?: SandboxBackend;
      memoryMode?: MemoryMode;
    };

    if (body.mode === "replay") {
      const replay = await launchRecordedReplayExperiment();
      after(async () => {
        await replay.replayPromise;
      });
      return NextResponse.json({
        experimentId: replay.experimentId,
        mode: "replay",
      });
    }

    if (!body.taskSlug || !body.baseline || !body.challenger) {
      return NextResponse.json(
        { error: "taskSlug, baseline, and challenger are required." },
        { status: 400 },
      );
    }

    const appOrigin = new URL(request.url).origin;

    const created = await launchLiveExperiment({
      title: body.title,
      taskSlug: body.taskSlug,
      customTask: body.customTask,
      baseline: body.baseline,
      challenger: body.challenger,
      sandboxBackend: body.sandboxBackend ?? "local-isolated",
      memoryMode: body.memoryMode ?? "cold",
      appOrigin,
    });

    after(async () => {
      await created.runPromise;
    });

    return NextResponse.json({
      experimentId: created.experimentId,
      baselineRunId: created.baselineRunId,
      challengerRunId: created.challengerRunId,
      mode: "live",
    });
  } catch (err) {
    captureRedactedError(err, { route: "/api/experiments" });
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
