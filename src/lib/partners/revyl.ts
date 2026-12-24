import verifyConfig, { type RevylCheckSpec } from "../../../verify.config";

export interface RevylVerificationReport {
  configured: boolean;
  project: string;
  targetUrl: string;
  status: "passed" | "failed" | "unconfigured";
  checks: Array<{
    id: string;
    name: string;
    passed: boolean;
    detail: string;
  }>;
}

export function isRevylConfigured(): boolean {
  return Boolean(process.env.REVYL_API_KEY?.trim());
}

export function getRevylCheckSpecs(): RevylCheckSpec[] {
  return verifyConfig.checks;
}

/**
 * Runs visual verification against a live preview URL when REVYL_API_KEY is configured.
 * Never fabricates pass results when credentials are absent.
 */
export async function runRevylVisualVerification(
  targetUrl: string,
): Promise<RevylVerificationReport> {
  const apiKey = process.env.REVYL_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      project: verifyConfig.project,
      targetUrl,
      status: "unconfigured",
      checks: verifyConfig.checks.map((c) => ({
        id: c.id,
        name: c.name,
        passed: false,
        detail: "REVYL_API_KEY not configured; visual verification skipped.",
      })),
    };
  }

  const res = await fetch("https://api.revyl.com/v1/verify", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      project: verifyConfig.project,
      url: targetUrl,
      checks: verifyConfig.checks,
    }),
  });

  if (!res.ok) {
    throw new Error(`Revyl verification API failed with HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    passed?: boolean;
    checks?: Array<{ id: string; name: string; passed: boolean; detail: string }>;
  };

  return {
    configured: true,
    project: verifyConfig.project,
    targetUrl,
    status: data.passed ? "passed" : "failed",
    checks: data.checks ?? [],
  };
}
