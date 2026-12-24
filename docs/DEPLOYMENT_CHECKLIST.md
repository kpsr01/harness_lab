# Deploying the competition upgrade

This upgrade changes both the Convex function contract and the Next.js launch path. Deploying only one side can break launches. Do not merge to the production branch and trigger the Vercel deploy until these prerequisites are ready.

## 1. Configure the existing deployments

Use secrets in the Vercel project settings (preview/production environments as appropriate) and Convex dashboard. Reuse the existing worker secret where configured, or generate independent random 32-byte values locally (for example, with `openssl rand -hex 32`). Never paste either into Git, a build log, a public preview, or chat.

- `HARNESS_LAB_WORKER_TOKEN`: server-only value shared exactly between the Next.js deployment and the matching Convex deployment. It authorizes worker mutations; do not expose it to operators or browsers.
- `HARNESS_LAB_ACCESS_TOKEN`: optional separate admin secret on Next.js only. Normal guest launches, custom coding tasks, Evolution studies and debriefs no longer require manual authentication. Admin authorization remains mandatory for private integrations such as the connected Composio account.
- `HARNESS_LAB_APP_ORIGIN`: trusted app HTTPS URL, e.g. `https://harness-lab-plum.vercel.app`. Set the same exact HTTPS origin in both the Next.js deployment and its paired Convex deployment for scheduled Evolution callbacks. The pinned, verified production Convex deployment defaults to its existing public Vercel origin if this variable is unset; all other deployments require an explicit origin. Use a distinct matching origin in isolated preview testing.
- Keep `HARNESS_LAB_ALLOW_LOCAL` unset in every hosted environment. Local mode is not an OS-level sandbox.
- Keep the existing provider credentials server-side (`ANTHROPIC_API_KEY`, configured partners, and other model providers if needed). Authorized operators may instead enter private OpenAI/Gemini model API keys in the Models step without configuring server model keys for those providers. Never store those request-scoped values in analytics, browser storage, logs, run documents, or exports. This does not bypass sandbox/partner authorization and does not include any consumer subscription quota.

Set separate credentials for optional adapters only after authorization, and verify each with a bounded smoke run before calling it live. In particular the readiness endpoint confirms configuration, not a successful paid integration.

Optional WorkOS: Configure `WORKOS_API_KEY`, `WORKOS_CLIENT_ID`, `WORKOS_REDIRECT_URI` (matching the deployed `/api/auth/workos/callback`), and `WORKOS_OPERATOR_USER_IDS` (exact authorized WorkOS user IDs, comma-separated). The existing operator token remains required to sign sessions; do not allow every AuthKit identity to start paid runs.

Optional browser grader: Set `HARNESS_LAB_DAYTONA_GRADER_SNAPSHOT` to a tested compatible snapshot containing Node, Playwright and Chromium to avoid per-run installs. Verify the actual variable and expected image from `.env.example`.

Optional: Configure the Convex-only `HARNESS_LAB_PUBLIC_LEGACY_IDS` as an explicit comma-separated allowlist of reviewed seeded live runs. Default curation contains the two initial genuine Firecrawl and Kanban experiments. Do not add custom/private records or scripted replay records.

## 2. Stage a paired rollout

- Use an isolated Convex dev deployment and matching Vercel preview for validation. Never connect a preview frontend to production if its schema/function contract is incompatible.
- Run dependency installation, TypeScript check, unit tests and production build. For browser grading, use a real Chromium executable and run `HARNESS_LAB_REQUIRE_BROWSER=1 npm test`. Browser unavailability is not a passing grade.
- Push Convex code using the existing authenticated CLI on the intended deployment. Check the selected deployment before the command. Set the worker token on that deployment first. Deploy the matching frontend with the corresponding Vercel environment variables. Plan a short maintenance window, since the old frontend cannot perform the new authenticated mutations.
- The homepage issues a signed HttpOnly visitor session automatically. No manual access token or daily guest quota has been added. Existing per-run budgets, sandbox isolation and global concurrency remain in effect. The hosting owner pays configured model, sandbox and partner usage unless a visitor supplies their own model API key; monitor provider usage separately.
- Run one authorized short live seeded experiment after both deployments are up, and only then reopen the public demo link. Validate sandbox cleanup and actual cost before repeated trials.

## 3. Verify the actual public entry point

- Homepage works in a signed-out browser. Public original trace loads, the primary arena is clear, and no historical replay is presented as a new experiment.
- Requests without a valid visitor or admin session are rejected for live launch; same-origin signed visitors can launch normally. Direct worker mutations are protected. Only the owner of a run or an admin may cancel it; private/custom data and unpublished study summaries remain private.
- A signed-out visitor receives the automatic session; a single bounded Daytona pair works through the UI without entering any access token. Cancellation works across workers; stale lease expiry eventually reclaims a stuck run.
- Check actual independently graded results, partner tool events and error handling. Do not claim browser or memory verification from credential presence.
- Verify actual generated export in a disposable workspace with the exact config.
- Set Sentry and optional provider configuration only where useful, review redaction, and confirm no sensitive content reaches monitoring.
- Refresh the Build Break log with verified deployment facts, actual commit(s), measured results and limitations. Submit only after reviewing the public repo and live URL.

## Boundaries

A credential-free grading VM prevents generated code from executing on the credential-bearing Vercel server. It is not adversarial-proof: the public challenge/grader definitions are inspectable, and code executed alongside a grader can attempt to misrepresent results. Do not use this prototype as a secure multi-tenant benchmark for hostile users. Ship the demo with trusted operators and published seeded evidence. Vercel worker time limits and remote provider outages still apply; the Convex lease prevents indefinite queued/running state but does not promise automatic resumption of a paid job.

Do not place real credentials into a demo, send secrets through browser preview URLs, or share private imported repository contents.

For scheduled Evolution Lab, also verify the [Evolution deployment contract](EVOLUTION_LAB.md), including matching app origin, immutable runtime revision, and callback reachability. Never start a paid evolution study for a smoke test without explicit operator/user approval.
