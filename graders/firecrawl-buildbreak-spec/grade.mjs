import path from "node:path";
import { pathToFileURL } from "node:url";

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  console.error("Usage: node grade.mjs <workspaceDir>");
  process.exit(2);
}

const checks = [];

async function runCheck(id, name, category, fn) {
  const started = Date.now();
  try {
    await fn();
    checks.push({ id, name, category, passed: true, durationMs: Date.now() - started, detail: "Passed" });
  } catch (err) {
    checks.push({
      id,
      name,
      category,
      passed: false,
      durationMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

const mod = await import(pathToFileURL(path.join(workspaceDir, "spec-validator.mjs")).href);

await runCheck("event-rules", "getEventRules matches live buildbreak.sh dates, maxTeamSize=2, totalWeeks=5", "functional", async () => {
  const rules = mod.getEventRules();
  if (
    rules?.startDate !== "2026-12-14" ||
    rules?.endDate !== "2027-01-15" ||
    rules?.maxTeamSize !== 2 ||
    rules?.totalWeeks !== 5
  ) {
    throw new Error(`Unexpected event rules: ${JSON.stringify(rules)}`);
  }
});

await runCheck("participant-credits", "getParticipantCreditPartners identifies daytona, photon, and anchorbrowser", "functional", async () => {
  const list = (mod.getParticipantCreditPartners() ?? []).map((x) =>
    String(x).toLowerCase().replace(/\s+/g, ""),
  );
  for (const req of ["daytona", "photon", "anchorbrowser"]) {
    if (!list.includes(req)) {
      throw new Error(`Missing participant-credit partner '${req}' in ${JSON.stringify(list)}`);
    }
  }
});

await runCheck("partner-docs-urls", "getPartnerDocsUrl returns accurate official docs domains from buildbreak.sh", "functional", async () => {
  const expected = {
    convex: "docs.convex.dev",
    daytona: "daytona.io/docs",
    firecrawl: "docs.firecrawl.dev",
    supermemory: "supermemory.ai/docs",
    anchorbrowser: "docs.anchorbrowser.io",
    mastra: "mastra.ai/docs",
  };
  for (const [id, domain] of Object.entries(expected)) {
    const url = mod.getPartnerDocsUrl(id);
    if (typeof url !== "string" || !url.includes(domain)) {
      throw new Error(`Expected ${id} docs URL containing '${domain}', got ${JSON.stringify(url)}`);
    }
  }
});

await runCheck("reject-pre-event", "validateSubmission rejects projects started before 2026-12-14", "regression", async () => {
  const res = mod.validateSubmission({
    repoUrl: "https://github.com/demo/app",
    liveUrl: "https://demo.vercel.app",
    startedAt: "2026-12-10",
    teamSize: 1,
    partnerIds: ["convex", "daytona"],
  });
  if (!res || res.eligible !== false) {
    throw new Error(`Expected eligible=false for pre-Dec-14 project, got ${JSON.stringify(res)}`);
  }
});

await runCheck("reject-oversized-team-or-missing-partner", "validateSubmission enforces maxTeamSize=2 and Convex + >=1 partner", "regression", async () => {
  const tooBig = mod.validateSubmission({
    repoUrl: "https://github.com/demo/app",
    liveUrl: "https://demo.vercel.app",
    startedAt: "2026-12-20",
    teamSize: 3,
    partnerIds: ["convex", "daytona"],
  });
  const convexOnly = mod.validateSubmission({
    repoUrl: "https://github.com/demo/app",
    liveUrl: "https://demo.vercel.app",
    startedAt: "2026-12-20",
    teamSize: 1,
    partnerIds: ["convex"],
  });
  if (tooBig?.eligible !== false || convexOnly?.eligible !== false) {
    throw new Error(`Expected both invalid submissions rejected: ${JSON.stringify({ tooBig, convexOnly })}`);
  }
});

await runCheck("accept-valid", "validateSubmission accepts compliant Build Break submission", "functional", async () => {
  const res = mod.validateSubmission({
    repoUrl: "https://github.com/demo/harness-lab",
    liveUrl: "https://harness-lab.vercel.app",
    startedAt: "2026-12-24",
    teamSize: 2,
    partnerIds: ["convex", "daytona", "firecrawl"],
  });
  if (!res || res.eligible !== true) {
    throw new Error(`Expected eligible=true, got ${JSON.stringify(res)}`);
  }
});

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
console.log(
  JSON.stringify({
    passed: passedChecks === totalChecks,
    score: Number((passedChecks / totalChecks).toFixed(2)),
    totalChecks,
    passedChecks,
    evaluatorVersion: "buildbreak-spec-grader@1.0.0",
    summary: `${passedChecks}/${totalChecks} independent Build Break spec checks passed.`,
    checks,
  }),
);
