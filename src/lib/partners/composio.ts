/**
 * Optional operator-only GitHub issue intake using Composio's documented
 * authenticated proxy endpoint: https://docs.composio.dev/reference/api-reference/tools/postToolsExecuteProxy
 * No generic agent tool, OAuth initiation, arbitrary endpoint or GitHub write.
 */
const proxyUrl = "https://backend.composio.dev/api/v3.1/tools/execute/proxy";
export const COMPOSIO_ENV = ["COMPOSIO_API_KEY", "COMPOSIO_GITHUB_ACCOUNT_ID", "COMPOSIO_GITHUB_USER_ID", "COMPOSIO_GITHUB_REPOS"] as const;
const repoPattern = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/;
function allowedRepos(): Set<string> {
  return new Set((process.env.COMPOSIO_GITHUB_REPOS ?? "").split(",").map(s => s.trim().toLowerCase()).filter(s => repoPattern.test(s)));
}
export function isComposioConfigured(): boolean {
  return COMPOSIO_ENV.every(key => process.env[key]?.trim()) && allowedRepos().size > 0;
}
export function parseIssueUrl(value: string) {
  const match = /^https:\/\/github\.com\/([a-zA-Z0-9][a-zA-Z0-9-]{0,38})\/([a-zA-Z0-9_.-]{1,100})\/issues\/([1-9][0-9]{0,8})\/?$/.exec(value.trim());
  if (!match || [".", ".."].includes(match[2])) throw new Error("Enter a canonical GitHub issue URL.");
  const repository = `${match[1]}/${match[2]}`;
  if (!allowedRepos().has(repository.toLowerCase())) throw new Error("This repository is not enabled for issue intake.");
  const number = Number(match[3]);
  return { repository, number, sourceUrl: `https://github.com/${repository}/issues/${number}` };
}
async function boundedResponse(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Composio returned no issue.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 512_000) throw new Error("Issue response exceeds the permitted size.");
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally { await reader.cancel().catch(() => {}); }
}

export async function importGitHubIssue(issueUrl: string): Promise<{ sourceUrl: string; repository: string; title: string; body: string; truncated: boolean }> {
  if (!isComposioConfigured()) throw new Error("Composio issue intake is not configured.");
  const issue = parseIssueUrl(issueUrl);
  // Only this fixed read-only API and server-selected connected account.
  const response = await fetch(proxyUrl, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": process.env.COMPOSIO_API_KEY!.trim() },
    body: JSON.stringify({
      connected_account_id: process.env.COMPOSIO_GITHUB_ACCOUNT_ID!.trim(),
      user_id: process.env.COMPOSIO_GITHUB_USER_ID!.trim(),
      endpoint: `https://api.github.com/repos/${issue.repository}/issues/${issue.number}`,
      method: "GET",
    }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Composio could not retrieve this issue.");
  const result = await boundedResponse(response) as { data?: unknown; status?: unknown };
  const data = result?.data as Record<string, unknown> | undefined;
  if (result?.status !== 200 || !data || data.pull_request || data.number !== issue.number ||
      typeof data.html_url !== "string" || data.html_url.toLowerCase() !== issue.sourceUrl.toLowerCase() ||
      typeof data.title !== "string" || (data.body !== null && typeof data.body !== "string")) {
    throw new Error("Composio returned an invalid or mismatched GitHub issue.");
  }
  const body = (data.body ?? "") as string;
  return { sourceUrl: issue.sourceUrl, repository: issue.repository,
    title: data.title.slice(0, 180), body: body.slice(0, 8000), truncated: body.length > 8000 || data.title.length > 180 };
}
