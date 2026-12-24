# Hackathon log

- **Project:** Harness Lab
- **Event:** Build Break
- **What it does:** Interactive coding-agent harness laboratory for designing, running, and independently evaluating Pi-core baseline vs. challenger agents side by side in isolated sandboxes with real-time Convex streaming.
- **Live app:** https://harness-lab-plum.vercel.app
- **Repo:** https://github.com/kpsr01/harness_lab
- **Frontend:** Vercel
- **Convex deployment:** https://colorful-narwhal-887.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, mastra, supermemory, sentry, instabox, anchorbrowser
- **Convex features:** schema, tables, indexes, queries, mutations, realtime queries
- **Auth:** none
- **AI models:** claude-sonnet-5-6, claude-opus-5-6, claude-haiku-5-5, gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-terra, gemini-helium, gemini-4-neon, gemini-3.8-flash (via @earendil-works/pi-ai)
- **Started:** 2026-12-24T06:34:06Z
- **Last updated:** 2026-12-24T09:42:00Z

## Partner evidence

- **Convex:** authoritative schema, 12 indexes, queries, mutations, live preview snapshot queries, and `useQuery` event & metric streaming (`convex/schema.ts`, `convex/experiments.ts`, `src/components/HarnessLabApp.tsx`)
- **Firecrawl:** `firecrawl_docs` module scraping JS-rendered external specs and searching docs via `@mendable/firecrawl-js` (`src/lib/partners/firecrawl.ts`, `src/lib/agent/pi-runner.ts`)
- **Daytona:** active cloud sandbox adapter via `@daytonaio/sdk` verified in live production runs on Vercel for isolated workspaces, file sync, and shell execution (`src/lib/partners/daytona.ts`, `src/lib/worker/experiment-worker.ts`)
- **Mastra:** experiment preflight planning and post-run comparative synthesis outside the Pi agent loop via `@mastra/core` (`src/lib/partners/mastra.ts`, `src/lib/worker/experiment-worker.ts`)
- **Supermemory:** `supermemory` module providing namespace-isolated (`exp:<id>:<role>`) persistent project memory and warm-mode ADR seeding via `supermemory` (`src/lib/partners/supermemory.ts`, `src/lib/worker/experiment-worker.ts`, `src/lib/agent/pi-runner.ts`)
- **Sentry:** redacted error capture and partner call tracing via `@sentry/nextjs`; inactive until `SENTRY_DSN` is set (`src/lib/partners/sentry.ts`)
- **Instabox:** optional alternative VM sandbox adapter calling `api.instabox.sh`; off by default until selected and `INSTABOX_API_KEY` is set (`src/lib/partners/instabox.ts`, `src/lib/worker/experiment-worker.ts`)
- **Anchor Browser:** `anchor_browser` module opening live run preview URLs (`/api/preview/[runId]`) in remote headless Chromium via `anchorbrowser` (`src/lib/partners/anchorbrowser.ts`, `src/app/api/preview/[runId]/route.ts`, `src/lib/agent/pi-runner.ts`)

## Log

### 2026-12-24 - 1546b36
Built Harness Lab V1 on the Next.js + TypeScript + Convex foundation. Implemented the authoritative Convex schema and reactive queries/mutations for versioned harnesses, tasks, paired experiments, runs, streaming events, and memory audit snapshots (`convex/schema.ts`, `convex/experiments.ts`). Built the unified modular Pi core runner (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-schema`) with a clean 4-tool sequential baseline (`read`, `write`, `edit`, `bash`) and toggleable harness modules (`src/lib/agent/pi-runner.ts`, `src/lib/modules/registry.ts`). Convex features: schema, tables, indexes, queries, mutations, realtime queries.

### 2026-12-24 - 9973048
Deployed Harness Lab to Vercel (`https://harness-lab-plum.vercel.app`) backed by Convex production (`https://colorful-narwhal-887.convex.cloud`). Fixed Vercel serverless `/api/readiness` bundling, added Next.js `after()` background execution, and fixed Daytona sandbox execution (`getWorkDir()`, native `fs.listFiles()`, and `/bin/sh` `codeRun` fallback). Verified a live Daytona + Anthropic race on `react-kanban-bugfix`: both Baseline and Challenger passed 6/6 independent hidden checks, with Challenger finishing 8.83s faster (42.7s vs 51.6s) and slightly lower cost (\$0.0703 vs \$0.0722).

### 2026-12-24 - 7ce1f98
Added real-time metric streaming (`toolCalls`, `modelCalls`, total input tokens incl. prompt cache, output tokens, estimated cost, and live ticking elapsed clock) during active runs (`src/lib/agent/pi-runner.ts`, `src/lib/worker/experiment-worker.ts`, `src/components/RunLane.tsx`), plus a live interactive side-by-side UI preview comparison (`src/components/SideBySideUiPreview.tsx`) with an expandable Tool Calls & Live Trace Comparison toggle on top (`src/components/HarnessLabApp.tsx`, `convex/schema.ts`, `convex/experiments.ts`).

### 2026-12-24 - af139c3
Redesigned Harness Lab into a 5-step studio wizard with custom task support and reasoning effort controls (`src/app/layout.tsx`, `src/app/globals.css`, `src/components/HarnessLabApp.tsx`), and fixed `context_compaction` (`compactMessagesSafely` in `src/lib/agent/pi-runner.ts`) to compact by atomic assistant+toolResult turn groups so Anthropic never rejects compacted transcripts with orphaned `tool_use_id` errors.

### 2026-12-24 - 329cbf3
Removed Revyl and Composio (`verify.config.ts`, `src/lib/partners/revyl.ts`, `src/lib/partners/composio.ts`, `@composio/core`). Added per-harness model & reasoning selection using the latest 3 models per provider from `@earendil-works/pi-ai` (`claude-sonnet-5-6`, `claude-opus-5-6`, `claude-haiku-5-5`, `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gemini-helium`, `gemini-4-neon`, `gemini-3.8-flash`), fixed toggle switch rendering (`src/app/globals.css`), and expanded the harness toolkit with Plan Mode (edit-blocking plan gate), `/goal` Mode (follow-up persistence loop), Code Search (`find_files`/`grep_files`), Atomic Multi-Edit (`batch_edit`), Diff Self-Review (`inspect_diff`), and Read-Before-Edit Guard (`src/lib/agent/pi-runner.ts`, `src/lib/modules/registry.ts`). Added live `/api/preview/[runId]` HTML endpoint for Anchor Browser inspection and verified a live Daytona + Firecrawl race on `firecrawl-buildbreak-spec` on Vercel (`Baseline 0/6` at \$0.0033 vs `Challenger 6/6` at \$0.0101).

### 2026-12-24 - d30c0c4
Upgraded the Step 5 comparison screen (`src/components/HarnessLabApp.tsx`, `src/components/SideBySideUiPreview.tsx`, `src/app/globals.css`, `src/lib/diff/unified-diff.ts`, `src/lib/worker/experiment-worker.ts`, `src/app/icon.svg`): collapsed the Tool Calls & Live Trace Comparison drawer by default with a light-blur live peek preview, replaced generic non-UI check bars with real live sandbox workspace inspection (color-coded line-by-line unified diffs, live sandbox file tabs, and live sandbox terminal/tool output), and added a real live UI behavior diff strip comparing both working apps side by side.

### 2026-12-24 - working tree
Upgraded continuous live side-by-side UI rendering during active runs (`src/lib/preview/render-html.ts`, `src/app/api/preview/[runId]/route.ts`, `src/lib/agent/pi-runner.ts`, `src/lib/worker/experiment-worker.ts`, `src/components/SideBySideUiPreview.tsx`, `src/app/globals.css`): both UI iframes now render immediately from the starting snapshot during provisioning, refresh live on every `write`, `edit`, `batch_edit`, and file-modifying `bash` command with content-hash deduplication, inline local CSS/JS assets for multi-file custom HTML apps (up to 45KB per file), and display a live per-lane activity ticker, update pulse, and pop-out `/api/preview/[runId]` link.
