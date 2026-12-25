import type { PartnerId, PartnerReadiness } from "@/lib/types/harness";
import { eventOutcome } from "../../../convex/evidence";

type PublicEvent = {
  kind: string;
  title: string;
  toolName?: string;
  timestamp: number;
};
type PublicRun = { status: string; sandboxBackend: string; sandboxId?: string; completedAt?: number; startedAt?: number };
export type PublicEvidenceRun = {
  experiment: { _id: string; taskSlug: string; runMode: string; status: string; createdAt: number; completedAt?: number };
  baselineRun: PublicRun | null;
  challengerRun: PublicRun | null;
  baselineEvents: PublicEvent[];
  challengerEvents: PublicEvent[];
};
type Observation = { partner: PartnerId; ok: boolean; at: number; experimentId?: string };

const mockTested = new Set<PartnerId>(["anchorbrowser", "instabox", "mastra", "supermemory"]);
/** Caller supplies only public, capability-free live-state responses. Re-check
 * live/seeded constraints defensively; no custom/private identifiers or content
 * are emitted, even when a malformed fixture is accidentally passed. */
export function collectPublicEvidence(
  rows: PublicEvidenceRun[],
  queriedAt?: number,
): Observation[] {
  const observations: Observation[] = queriedAt === undefined ? [] : [{ partner: "convex", ok: true, at: queriedAt }];
  const seen = new Set<string>();
  for (const row of rows) {
    const exp = row.experiment;
    if (seen.has(exp._id) || exp.runMode !== "live" || exp.taskSlug === "custom" ||
        exp.taskSlug.startsWith("custom-") || !["completed", "failed", "cancelled"].includes(exp.status)) continue;
    seen.add(exp._id);
    for (const [run, events] of [[row.baselineRun, row.baselineEvents], [row.challengerRun, row.challengerEvents]] as const) {
      if (!run || !run.sandboxId || !["daytona", "instabox"].includes(run.sandboxBackend)) continue;
      if (events.some(event => event.kind === "lifecycle" && event.title === `${run.sandboxBackend} sandbox provisioned`)) continue;
      observations.push({ partner: run.sandboxBackend as "daytona" | "instabox", ok: true,
        at: run.startedAt ?? exp.createdAt, experimentId: exp._id });
    }
    for (const lane of [row.baselineEvents, row.challengerEvents]) {
      for (const event of lane) {
        const outcome = eventOutcome(event);
        if (outcome) observations.push({ ...outcome, at: event.timestamp, experimentId: exp._id });
      }
    }
  }
  return observations;
}

export function attachPublicEvidence(
  partners: PartnerReadiness[],
  observations: Observation[],
  inspectedRuns: number,
  auditAvailable: boolean,
): PartnerReadiness[] {
  return partners.map(partner => {
    const samples = observations.filter(o => o.partner === partner.id).sort((a, b) => b.at - a.at);
    const latest = samples[0];
    if (!latest) return {
      ...partner,
      evidence: {
        status: "untested",
        detail: auditAvailable
          ? `No verified adapter outcome found in ${inspectedRuns} recent public comparisons (up to 250 latest events per lane). Private runs excluded.`
          : "Public runtime evidence could not be read. Configuration alone is not proof of success.",
        ...(mockTested.has(partner.id) ? { source: "mock-contract" } : {}),
        inspectedRuns,
      },
    };
    const successes = samples.filter(o => o.ok).length;
    const failures = samples.length - successes;
    return {
      ...partner,
      evidence: {
        status: latest.ok ? "observed" : "failed",
        source: "public-live",
        detail: partner.id === "convex" ? "Read-only public Convex query succeeded. No private data inspected."
          : partner.id === "daytona" || partner.id === "instabox" ? latest.ok ? "Public live run reached a successfully provisioned sandbox. This does not verify grading or resource teardown." : "Public live sandbox provisioning failed. The provider call did not establish a usable sandbox."
          : `Latest observed ${latest.ok ? "successful operation" : "failed operation"} in a public live comparison. Historical operation evidence from bounded trace windows, not a current provider health check.`,
        observedAt: latest.at,
        successes,
        failures,
        inspectedRuns,
        ...(latest.experimentId ? { experimentId: latest.experimentId } : {}),
      },
    };
  });
}
