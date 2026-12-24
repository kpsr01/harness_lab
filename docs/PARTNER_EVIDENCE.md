# Partner evidence and private issue intake

## Interpreting integration readiness

- `GET /api/readiness` is a fast configuration/task catalog endpoint. Credential presence is not evidence of runtime success. The returned `evidenceEndpoint` is fetched separately by the Partner Stack modal.
- `GET /api/readiness/evidence` reads at most eight recent published live comparisons from Convex, with up to 250 latest events per lane, a 4.5-second audit deadline and short server-side cache. No operator token, private experiment ID, credential value or arbitrary tool output is returned. A timeout, missing evidence or absence from public windows is **not** proof of failure. Historical observation is not a provider health probe.
- Only server-authored adapter outcome events count; tool starts, agent statements, module toggles, synthetic replay and mocked contracts do not. The modal reports timestamps, observed/failure counts and an inspectable source comparison when available. Sandbox evidence establishes successful provisioning, not successful teardown or grading. Mastra now emits an explicit completion/failure event from the actual workflow result, rather than treating any completed experiment as proof.
- WorkOS, Sentry, and Composio do not expose private operator activity through the public audit. When their real integrations are verified by an operator, record concise, redacted verification in the build log, but do not publish private records to manufacture a green badge.

## Composio read-only GitHub issue flow

This is a new optional input path, not an agent tool and not an OAuth/login flow. It uses Composio's [authenticated proxy API](https://docs.composio.dev/reference/api-reference/tools/postToolsExecuteProxy), with a fixed `GET https://api.github.com/repos/{owner}/{repo}/issues/{number}` upstream request. No generic proxy parameters or writes are accessible.

To enable for an authorized operator:

1. In Composio, configure a dedicated GitHub connected account with only the repositories and issue-read permissions needed. Avoid organization-wide repository or write scopes.
2. Set `COMPOSIO_API_KEY`, `COMPOSIO_GITHUB_ACCOUNT_ID`, `COMPOSIO_GITHUB_USER_ID`, and `COMPOSIO_GITHUB_REPOS` (comma-separated owner/repo names) server-side; operator access must also be enabled. Never place credentials in a client bundle or request body.
3. Sign in, choose Custom Task, paste an allowlisted issue URL, and select **Preview issue**. Inspect the returned title/body and source before selecting **Replace draft title and instructions**. No model executes the issue automatically; the imported content is an untrusted task description in a private custom draft. Repository snapshot creation and commit pinning are separate steps.
4. Verify the title, source URL and description against the authorized GitHub issue; try a non-allowlisted URL and confirm it is rejected. The route exposes no provider response metadata or raw upstream errors. Do not use sensitive issue bodies for hackathon demonstrations.

## Verification status

Local mock contracts cover the authenticated proxy path, response identity validation and pre-network URL allowlist rejection, along with public evidence provenance. They spend no credits and authenticate no provider account. The Composio integration has **not** been verified with live credentials; configuration and mock tests are not live evidence.

Additional real-provider tests, if an operator explicitly chooses to run them, should use seeded non-sensitive challenges, minimal budgets, and intentional publication only after reviewing the recorded traces. Do not run paid provider calls simply by opening readiness. Anchor Browser, Firecrawl and Supermemory adapter tests can be run locally without credentials as part of the standard test suite, and public comparison replay remains the primary source of historical observed operations.
