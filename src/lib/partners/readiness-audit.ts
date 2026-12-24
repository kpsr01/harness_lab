import { ConvexHttpClient } from "convex/browser";
import { api } from "../../../convex/_generated/api";
import { getPartnerReadinessList } from "./readiness";
import { attachPublicEvidence, collectPublicEvidence, type PublicEvidenceRun } from "./public-evidence";
import type { PartnerReadiness } from "@/lib/types/harness";

const DEADLINE_MS = 4500;
const MAX_PUBLIC_COMPARISONS = 8;
const CACHE_MS = 45_000;
let cached: { until: number; partners: PartnerReadiness[] } | undefined;
let pending: Promise<PartnerReadiness[]> | undefined;

async function inspect(): Promise<PartnerReadiness[]> {
  const partners = getPartnerReadinessList();
  const rows: PublicEvidenceRun[] = [];
  let queriedAt: number | undefined;
  let closed = false;
  const url = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (!url) return attachPublicEvidence(partners, [], 0, false);
  let deadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      new Promise<void>(resolve => { deadline = setTimeout(resolve, DEADLINE_MS); }),
      (async () => {
        const client = new ConvexHttpClient(url);
        // These are public read queries only: no worker token, no read token,
        // no direct database access or user/tenant-specific experiment IDs.
        const recent = await client.query(api.experiments.listRecentExperiments, { limit: MAX_PUBLIC_COMPARISONS });
        if (closed) return;
        queriedAt = Date.now();
        const candidates = recent.filter(exp => exp.runMode === "live" && ["completed","failed","cancelled"].includes(exp.status));
        await Promise.allSettled(candidates.map(async exp => {
          const row = await client.query(api.experiments.getExperimentLiveState, { experimentId: exp._id });
          if (row && !closed) rows.push(row as PublicEvidenceRun);
        }));
      })(),
    ]);
  } catch {
    // Never substitute old synthetic health or expose transport error text.
  } finally {
    closed = true;
    clearTimeout(deadline);
  }
  return attachPublicEvidence(partners, collectPublicEvidence(rows, queriedAt), rows.length, queriedAt !== undefined);
}

export async function auditPartnerReadiness(): Promise<PartnerReadiness[]> {
  if (cached && cached.until > Date.now()) return cached.partners;
  if (!pending) {
    pending = inspect().then(partners => {
      cached = { until: Date.now() + CACHE_MS, partners };
      return partners;
    }).finally(() => { pending = undefined; });
  }
  return pending;
}
