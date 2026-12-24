import { NextResponse } from "next/server";
import { getSeededTasks } from "@/lib/challenges/catalog";
import {
  getModelProviderReadiness,
  getPartnerReadinessList,
} from "@/lib/partners/readiness";
import { getActiveExperimentCount } from "@/lib/worker/state";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    partners: getPartnerReadinessList(),
    evidenceEndpoint: "/api/readiness/evidence",
    providers: getModelProviderReadiness(),
    tasks: getSeededTasks().map((t) => ({
      slug: t.slug,
      title: t.title,
      category: t.category,
      difficulty: t.difficulty,
      description: t.description,
      instructions: t.instructions,
      baseCommit: t.baseCommit,
      snapshotHash: t.snapshotHash,
      evaluatorVersion: t.evaluatorVersion,
      memoryFollowUpOf: t.memoryFollowUpOf,
      recommendedModules: t.recommendedModules,
      defaultMemoryMode: t.defaultMemoryMode ?? "cold",
    })),
    activeExperiments: getActiveExperimentCount(),
  });
}
