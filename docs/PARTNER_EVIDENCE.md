# Partner evidence

## Interpreting integration readiness

- `GET /api/readiness` is a fast configuration/task catalog endpoint. Credential presence is not evidence of runtime success. The returned `evidenceEndpoint` is fetched separately.
- `GET /api/readiness/evidence` reads at most eight recent published live comparisons from Convex, with up to 250 latest events per lane, a 4.5-second audit deadline and short server-side cache. No operator token, private experiment ID, credential value or arbitrary tool output is returned. A timeout, missing evidence or absence from public windows is **not** proof of failure. Historical observation is not a provider health probe.
- Only server-authored adapter outcome events count; tool starts, agent statements, module toggles, synthetic replay and mocked contracts do not. It reports timestamps, observed/failure counts and an inspectable source comparison when available. Sandbox evidence establishes successful provisioning, not successful teardown or grading. Mastra now emits an explicit completion/failure event from the actual workflow result, rather than treating any completed experiment as proof.
- Sentry does not expose private operator activity through the public audit. When its real integration is verified by an operator, record concise, redacted verification in the build log, but do not publish private records to manufacture a green badge.

## Verification status

Local mock contracts cover where public evidence comes from. They spend no credits and authenticate no provider account. Configuration and mock tests are not live evidence.

Additional real-provider tests, if an operator explicitly chooses to run them, should use seeded non-sensitive challenges, minimal budgets, and intentional publication only after reviewing the recorded traces. Do not run paid provider calls simply by opening readiness. Anchor Browser, Firecrawl and Supermemory adapter tests can be run locally without credentials as part of the standard test suite, and public comparison replay remains the primary source of historical observed operations.
