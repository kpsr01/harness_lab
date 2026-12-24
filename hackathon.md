# Hackathon log

- **Project:** Harness Lab
- **Event:** Build Break
- **What it does:** Interactive coding-agent harness laboratory with live isolated paired experiments, measured context, and a durable evidence-guided module evolution loop validated on a separate frozen task.
- **Live app:** https://harness-lab-plum.vercel.app
- **Repo:** https://github.com/kpsr01/harness_lab
- **Frontend:** Vercel
- **Convex deployment:** https://colorful-narwhal-887.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, mastra, supermemory
- **Convex features:** schema, tables, indexes, queries, protected mutations, internal mutations, scheduled functions, realtime queries
- **Auth:** Other (signed anonymous visitor sessions for judges; protected operational routes remain separate; optional WorkOS unconfigured)
- **AI models:** claude-sonnet-5-6, claude-opus-5-6, claude-haiku-5-5, gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-terra, gemini-helium, gemini-4-neon, gemini-3.8-flash (via @earendil-works/pi-ai; Anthropic claude-haiku-5-5 verified live post-upgrade; OpenAI and Gemini server keys unconfigured, BYOK validated without live paid calls)
- **Started:** 2026-12-24T06:57:41Z
- **Last updated:** 2026-12-24T17:30:59Z

## Partner evidence

The stack above identifies the five publicly observed integrations. The evidence endpoint distinguishes an installed or configured adapter from a successful operation.

- **Convex:** persisted tasks, harness versions, paired runs, reactive event streams, scheduled leases, independently recorded grades, and durable Evolution orchestration. Public production queries and the published study returned successfully (`convex/schema.ts`, `convex/experiments.ts`, `convex/evolution.ts`, `src/components/HarnessLabApp.tsx`).
- **Firecrawl:** real scrape/search from the Firecrawl-only controlled external-spec runs; see the linked benchmark table below (`src/lib/partners/firecrawl.ts`, `src/lib/agent/pi-runner.ts`).
- **Daytona:** real isolated coding sandboxes and separate grading sandboxes; publicly observed provisioned-run events and completed independent grades (`src/lib/partners/daytona.ts`, `src/lib/worker/experiment-worker.ts`, `src/lib/grader/runner.ts`).
- **Mastra:** real paired-run orchestration outside the Pi core; public workflow-completed adapter events, including controlled runs (`src/lib/partners/mastra.ts`, `src/lib/worker/experiment-worker.ts`).
- **Supermemory:** isolated project memory; verified live indexing/recall of three labeled synthetic ADRs, an actual one-hit search and note write in a [single-module warm comparison](https://harness-lab-plum.vercel.app/?experiment=j57dwrwbsy7vaw17p4sct0hbn18mpxnk). Synthetic prior-session fixture, not a live previous-agent-session transfer (`src/lib/partners/supermemory.ts`, `src/lib/partners/prior-memory.ts`, `src/lib/worker/experiment-worker.ts`, `src/lib/agent/pi-runner.ts`).

Additional source-wired adapters (not counted as publicly working integrations):

- **Anchor Browser:** a controlled visual-debugging run attempted real DOM inspection and returned HTTP 401; the key-presence flag is not verification. No further attempts with rejected credentials (`src/lib/partners/anchorbrowser.ts`, `src/app/api/preview/[runId]/route.ts`).
- **WorkOS:** optional AuthKit operator login with allowlist; unconfigured in production (`src/lib/partners/workos.ts`, `src/app/api/auth/workos/login/route.ts`).
- **Sentry:** optional redacted error capture, unconfigured in production (`src/lib/partners/sentry.ts`, `src/instrumentation.ts`).
- **Instabox:** optional alternate VM adapter, unconfigured in production (`src/lib/partners/instabox.ts`).
- **Composio:** optional admin-authorized GitHub issue proxy, local contracts only and unconfigured in production (`src/lib/partners/composio.ts`).

## Log

### 2026-12-24 - 1546b36
Built Harness Lab V1 on the Next.js + TypeScript + Convex foundation. Implemented the authoritative Convex schema and reactive queries/mutations for versioned harnesses, tasks, paired experiments, runs, streaming events, and memory audit snapshots (`convex/schema.ts`, `convex/experiments.ts`). Built the unified modular Pi core runner (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-schema`) with a clean 4-tool sequential baseline (`read`, `write`, `edit`, `bash`) and toggleable harness modules (`src/lib/agent/pi-runner.ts`, `src/lib/modules/registry.ts`). Convex features: schema, tables, indexes, queries, mutations, realtime queries.

### 2026-12-24 - 9973048
Deployed Harness Lab to Vercel (`https://harness-lab-plum.vercel.app`) backed by Convex production (`https://colorful-narwhal-887.convex.cloud`). Fixed Vercel serverless `/api/readiness` bundling, added Next.js `after()` background execution, and fixed Daytona sandbox execution (`getWorkDir()`, native `fs.listFiles()`, and `/bin/sh` `codeRun` fallback). Verified a live Daytona + Anthropic race on `react-kanban-bugfix`: both Baseline and Challenger passed 6/6 independently run checks, with Challenger finishing 8.83s faster (42.7s vs 51.6s) and slightly lower cost (\$0.0703 vs \$0.0722).

### 2026-12-24 - 7ce1f98
Added real-time metric streaming (`toolCalls`, `modelCalls`, total input tokens incl. prompt cache, output tokens, estimated cost, and live ticking elapsed clock) during active runs (`src/lib/agent/pi-runner.ts`, `src/lib/worker/experiment-worker.ts`, `src/components/RunLane.tsx`), plus a live interactive side-by-side UI preview comparison (`src/components/SideBySideUiPreview.tsx`) with an expandable Tool Calls & Live Trace Comparison toggle on top (`src/components/HarnessLabApp.tsx`, `convex/schema.ts`, `convex/experiments.ts`).

### 2026-12-24 - af139c3
Redesigned Harness Lab into a 5-step studio wizard with custom task support and reasoning effort controls (`src/app/layout.tsx`, `src/app/globals.css`, `src/components/HarnessLabApp.tsx`), and fixed `context_compaction` (`compactMessagesSafely` in `src/lib/agent/pi-runner.ts`) to compact by atomic assistant+toolResult turn groups so Anthropic never rejects compacted transcripts with orphaned `tool_use_id` errors.

### 2026-12-24 - 329cbf3
Removed Revyl and Composio (`verify.config.ts`, `src/lib/partners/revyl.ts`, `src/lib/partners/composio.ts`, `@composio/core`). Added per-harness model & reasoning selection using the latest 3 models per provider from `@earendil-works/pi-ai` (`claude-sonnet-5-6`, `claude-opus-5-6`, `claude-haiku-5-5`, `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gemini-helium`, `gemini-4-neon`, `gemini-3.8-flash`), fixed toggle switch rendering (`src/app/globals.css`), and expanded the harness toolkit with Plan Mode (edit-blocking plan gate), `/goal` Mode (follow-up persistence loop), Code Search (`find_files`/`grep_files`), Atomic Multi-Edit (`batch_edit`), Diff Self-Review (`inspect_diff`), and Read-Before-Edit Guard (`src/lib/agent/pi-runner.ts`, `src/lib/modules/registry.ts`). Added live `/api/preview/[runId]` HTML endpoint for Anchor Browser inspection and verified a live Daytona + Firecrawl race on `firecrawl-buildbreak-spec` on Vercel (`Baseline 0/6` at \$0.0033 vs `Challenger 6/6` at \$0.0101).

### 2026-12-24 - 8fb1055 / d30c0c4
Upgraded the Step 5 comparison screen (`src/components/HarnessLabApp.tsx`, `src/components/SideBySideUiPreview.tsx`, `src/app/globals.css`, `src/lib/diff/unified-diff.ts`, `src/lib/worker/experiment-worker.ts`, `src/app/icon.svg`): collapsed the Tool Calls & Live Trace Comparison drawer by default with a light-blur live peek preview, replaced generic non-UI check bars with real live sandbox workspace inspection (color-coded line-by-line unified diffs, live sandbox file tabs, and live sandbox terminal/tool output), and added a real live UI behavior diff strip comparing both working apps side by side.

### 2026-12-24 - fcddb29
Upgraded continuous live side-by-side UI rendering during active runs (`src/lib/preview/render-html.ts`, `src/app/api/preview/[runId]/route.ts`, `src/lib/agent/pi-runner.ts`, `src/lib/worker/experiment-worker.ts`, `src/components/SideBySideUiPreview.tsx`, `src/app/globals.css`): both UI iframes now render immediately from the starting snapshot during provisioning, refresh live on every `write`, `edit`, `batch_edit`, and file-modifying `bash` command with content-hash deduplication, inline local CSS/JS assets for multi-file custom HTML apps (up to 45KB per file), and display a live per-lane activity ticker, update pulse, and pop-out `/api/preview/[runId]` link.

### 2026-12-24 - 6e31430
Reworked Harness Lab into an arena-first experiment workstation with Harness X-Ray event playback, evidence-linked debrief, bounded repeat/ablation studies, exact configuration export, pinned public GitHub task snapshots, and request-scoped OpenAI/Gemini BYOK inputs (`src/components/ExperimentArena.tsx`, `src/components/HarnessXRay.tsx`, `src/components/ExperimentDebrief.tsx`, `src/lib/security/provider-keys.ts`, `src/lib/security/operator-session.ts`, `convex/experiments.ts`, `convex/debrief.ts`). Added authenticated operator sessions, protected Convex worker writes, private read capabilities, leases, scheduled stale-run recovery, off-server independent Daytona grading with Playwright Chromium checks, and updated partner adapters. Local `HARNESS_LAB_REQUIRE_BROWSER=1 npm test` passed 58/58 tests across 12 suites with real Chromium.

### 2026-12-24 - 2adb766
Completed the coordinated preview and production rollout of PR #1 (`acf798f`) to `https://harness-lab-plum.vercel.app` and `https://colorful-narwhal-887.convex.cloud` with independent random `HARNESS_LAB_WORKER_TOKEN` (Convex + Vercel), `HARNESS_LAB_ACCESS_TOKEN` (Vercel only), and `HARNESS_LAB_APP_ORIGIN=https://harness-lab-plum.vercel.app`, keeping `HARNESS_LAB_ALLOW_LOCAL` unset and preserving existing provider credentials. Fixed three deployment blockers caught during rollout: scoped Vercel preview `CONVEX_DEPLOY_KEY` and `NEXT_PUBLIC_CONVEX_URL` to isolated Convex dev (`chatty-toucan-91.convex.cloud`), renamed `convex/worker-auth.ts` to `convex/workerAuth.ts` (`e49613a`) to satisfy Convex module path rules, and replaced `sandbox.fs.downloadFileStream` with serverless-safe `sandbox.fs.downloadFile` in `src/lib/partners/daytona.ts` (`2adb766`) after the first production smoke run caught a Vercel serverless streaming error during workspace export. Verified in production: signed-out arena homepage, curated public recorded demo and Harness X-Ray playback with zero console errors, `/api/readiness` (6/9 configured), anonymous launch/cancel and direct Convex mutation rejection, operator login/logout, `local-isolated` rejection, OpenAI/Gemini BYOK UI and server validation/redaction guards, debrief (`200`), and export (`200`). Observed live private Daytona + Anthropic + Mastra + Convex smoke run (`j570rvkay1sry9km3j2c8andgh8mqant`, `react-kanban-bugfix`, `claude-haiku-5-5`, Control vs `verification_loop`): both lanes passed 6/6 independent checks (4 functional/regression + 2 real Chromium browser checks via `kanban-grader@2.0.0` in credential-free Daytona grading VMs), Baseline 10.14s / \$0.001759 vs Challenger 10.40s / \$0.001913, with the private run isolated from public `listRecentExperiments`. Live post-upgrade runs for Supermemory, Anchor Browser, Firecrawl, WorkOS, Sentry, Instabox, and paid OpenAI/Gemini BYOK calls were not executed.

### 2026-12-24 - Evolution Lab upgrade (source, deployment pending)
Implemented a persisted Convex study scheduler with immutable initial harness, task/evaluator/runtime fingerprints, budget reservations, adaptive deterministic module selection from prior training observations, paired Mastra/Daytona execution, independent decisions and a frozen transfer evaluation. Public completed-study summaries expose only explicitly published seeded results and no private read capabilities. Added an arena-first Evolution Lab interface, actual lineage and Pareto visualizations, Context Microscope per-turn numeric telemetry with measured compaction and provider usage, validated editable module settings, trace paging and a public-history index, three frozen coding reproductions with 26 independent behavioral checks, and evidence-first comparison UI. Added automatic signed visitor sessions so judges can use comparisons, studies and AI debrief without a manually entered token; no extra guest daily quota, existing bounded experiment policies and worker authorization remain. Optional protected integrations still require admin access. Added dynamic public-only partner evidence and optional read-only Composio issue intake. See the updated deploy checklist, benchmark provenance and partner evidence docs. Do not claim a production evolution, new provider success or paid measurements until observed.

Local verification: 93 tests passed (20 files), application and Convex TypeScript checks passed, and the Next.js production build succeeded. A local production HTTP smoke confirmed auto-issued guest sessions without an access token and guest requests reaching task/study validation. No new paid live experiments or full browser walkthrough were executed.

### 2026-12-24 - 936d866 (production judge-access rollout)
GitHub's Vercel integration deployed PR #2 together with Convex functions. Verified the public homepage, guest session issuance (`required:false`, `guestReady:true`), guest launch without a manual token, and the Evolution configuration and callback. In a private seeded billing regression smoke, both Daytona/Anthropic lanes passed 8/8 independent checks: control 12.401s / $0.002156 estimated model spend; challenger 11.359s / $0.002063. Private results were inaccessible without their capability. The guest Evolution study completed one training and one held-out pair: training both 8/8 and the verification module was rejected (no material improvement); identical control configurations on the holdout each passed 8/8, so no improvement is claimed. The study remains unpublished. Browser inspection confirmed the refreshed homepage and Evolution design, with no mandatory access token. AI debrief generation initially returned deterministic fallback; added forced structured response handling and strict evidence validation, pending live retest.


### 2026-12-24 - 5eb609d through c5aa13e (judge experience)
Rebuilt the UI as a single comparison workspace with the same live modules, compact model selection and API-key fields, optional advanced setup, clear measured-result lanes, recorded run links, and consistent Evolution layout. All frontend and runtime checks remained intact: 95/95 Vitest tests, TypeScript check, successful deployed Vercel build, actual 1280×800 and 390×844 homepage and results rendering with no horizontal overflow. No new guest quota or mandatory login.

### 2026-12-24 - Final production proof
Ran controlled seeded studies in production on `c5aa13e` with Claude Haiku 5.5, temperature 0, thinking off, max output 4096, 16 turns and 36 tools per lane. Each pair froze model, task/evaluator version and lane budgets, with independent isolated Daytona sandboxes. Results include both successful and unsuccessful module changes; single runs are exploratory, not estimates of population-level effects. All comparison links and the Evolution summary are public; the private internal study runs and raw prompts are excluded. Cost values are model estimates, excluding sandbox and partner charges.

- Three Firecrawl-only cold pairs: 2/6 → 6/6 in all three; 6/18 vs 18/18 total independent checks, 38 successful Firecrawl operations, median 17.117s → 42.979s and $0.002725 → $0.012896 estimated model cost. Correctness improved, costs and time increased.
- One Supermemory-only warm pair with a labeled synthetic ADR archive: 3/6 → 6/6, 17.303s → 15.346s, $0.002615 → $0.002788. Verified three ADRs indexed/recalled, search hit and note save. No claim of true previous-session transfer.
- One Anchor-only cold Kanban pair: both 6/6, but real browser POST HTTP 401. Credential presence is not success; failed evidence retained.
- Published Evolution: two training trials (code search rejected; verification accepted at equal 10/10 and 23.5% lower estimated model cost); held-out 8/8 both but variant cost 17.6% higher. Marked regressed; no generalization claim.
- Five public A/B pairs plus three study pairs (16 lane runs), total observed estimated model spend $0.079683 excluding partners and sandbox charges. 95/95 tests and typecheck passed.

See [judge evidence and demo links](docs/JUDGE_EVIDENCE.md) for each public comparison, published study, frozen snapshots, evaluator versions and reproduction instructions.
