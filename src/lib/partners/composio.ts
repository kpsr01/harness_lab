import { Composio } from "@composio/core";

export interface GitHubContextResult {
  repo: string;
  action: string;
  data: unknown;
}

export function isComposioConfigured(): boolean {
  return Boolean(process.env.COMPOSIO_API_KEY?.trim());
}

/**
 * Authorized, read-only GitHub repository and issue context adapter via Composio.
 * Only read-only slugs are permitted.
 */
const ALLOWED_READONLY_TOOLS = new Set([
  "GITHUB_GET_A_REPOSITORY",
  "GITHUB_LIST_REPOSITORY_ISSUES",
  "GITHUB_GET_AN_ISSUE",
]);

export async function fetchReadOnlyGitHubContext(params: {
  owner: string;
  repo: string;
  issueNumber?: number;
  userId?: string;
}): Promise<GitHubContextResult> {
  const apiKey = process.env.COMPOSIO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "COMPOSIO_API_KEY is not configured. Set COMPOSIO_API_KEY to fetch read-only GitHub context via Composio.",
    );
  }

  const composio = new Composio({ apiKey });
  const toolSlug = params.issueNumber
    ? "GITHUB_GET_AN_ISSUE"
    : "GITHUB_LIST_REPOSITORY_ISSUES";

  if (!ALLOWED_READONLY_TOOLS.has(toolSlug)) {
    throw new Error(`Disallowed Composio tool: ${toolSlug}`);
  }

  const result = await composio.tools.execute(toolSlug, {
    userId: params.userId ?? process.env.COMPOSIO_USER_ID ?? "harness-lab-default",
    arguments: params.issueNumber
      ? {
          owner: params.owner,
          repo: params.repo,
          issue_number: params.issueNumber,
        }
      : {
          owner: params.owner,
          repo: params.repo,
          per_page: 10,
          state: "open",
        },
  });

  return {
    repo: `${params.owner}/${params.repo}`,
    action: toolSlug,
    data: result,
  };
}
