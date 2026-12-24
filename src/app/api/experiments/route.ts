import { after, NextResponse } from "next/server";
import { launchRecordedReplayExperiment } from "@/lib/replay/recorded-experiment";
import { captureRedactedError, redactSensitiveText } from "@/lib/partners/sentry";
import { launchLiveExperiment } from "@/lib/worker/experiment-worker";
import { boundedJson, isSameOrigin, isOperatorAuthenticated } from "@/lib/security/operator-session";
import { guestOwnerId, requireRunner } from "@/lib/security/guest-session";
import { validateLaunch } from "@/lib/security/launch-validation";
import { type ProviderKeys, redactRequestKeys } from "@/lib/security/provider-keys";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function getTrustedAppOrigin(request: Request): string | undefined {
  // Never build a capability-bearing preview URL using a caller-controlled Host
  // header in production. Configure an explicit trusted deployed app origin.
  const explicit = process.env.HARNESS_LAB_APP_ORIGIN?.trim();
  const deployed = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  const configured = explicit || (deployed ? `https://${deployed}` : undefined);
  if (configured) {
    const origin = new URL(configured);
    if (origin.protocol !== "https:" && process.env.NODE_ENV === "production") throw new Error("Production previews require HTTPS.");
    return origin.origin;
  }
  if (process.env.NODE_ENV !== "production") return new URL(request.url).origin;
  return undefined;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin action is not allowed." }, { status: 403 });
  let ephemeralKeys: ProviderKeys | undefined;
  try {
    const body = await boundedJson(request);
    if (body && typeof body === "object" && "mode" in body && body.mode === "replay") {
      // Replay is a read of authentic prior live results, not a paid run or write.
      const replay = await launchRecordedReplayExperiment();
      return NextResponse.json({ experimentId: replay.experimentId, mode: "replay" });
    }
    const denied = requireRunner(request);
    if (denied) return denied;
    const input = validateLaunch(body);
    ephemeralKeys = input.providerKeys;
    const owner = isOperatorAuthenticated(request) ? undefined : guestOwnerId(request) ?? undefined;
    const created = await launchLiveExperiment({ ...input, guestOwnerId: owner, appOrigin: getTrustedAppOrigin(request) });
    after(async () => { await created.runPromise; });
    return NextResponse.json({
      experimentId: created.experimentId,
      baselineRunId: created.baselineRunId,
      challengerRunId: created.challengerRunId,
      privateReadToken: created.privateReadToken,
      manageToken: created.manageToken,
      mode: "live",
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const message = redactSensitiveText(redactRequestKeys(err instanceof Error ? err.message : String(err), ephemeralKeys));
    captureRedactedError(ephemeralKeys ? new Error(message) : err, { route: "/api/experiments" });
    return NextResponse.json({ error: message.slice(0, 400) }, { status: 400 });
  }
}
