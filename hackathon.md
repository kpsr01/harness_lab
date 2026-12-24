# Hackathon log

- **Project:** Harness Lab
- **Event:** Build Break
- **What it does:** Interactive coding-agent harness laboratory for designing, running, and independently evaluating Pi-core baseline vs. challenger agents side by side in isolated sandboxes with real-time Convex streaming.
- **Live app:** https://harness-lab-plum.vercel.app
- **Repo:** https://github.com/kpsr01/harness_lab
- **Frontend:** Vercel
- **Convex deployment:** https://colorful-narwhal-887.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, composio, mastra, revyl, supermemory, sentry, instabox, anchorbrowser
- **Convex features:** schema, tables, indexes, queries, mutations, realtime queries
- **Auth:** none
- **AI models:** claude-sonnet-4-6 (via @earendil-works/pi-ai)
- **Started:** 2026-12-24T06:34:06Z
- **Last updated:** 2026-12-24T08:29:45Z

## Partner evidence

- **Convex:** authoritative schema, 12 indexes, queries, mutations, and live `useQuery` event & metric streaming (`convex/schema.ts`, `convex/experiments.ts`, `src/components/HarnessLabApp.tsx`)
- **Firecrawl:** optional `firecrawl_docs` module scraping and searching external docs via `@mendable/firecrawl-js`; off by default until enabled and `FIRECRAWL_API_KEY` is set (`src/lib/partners/firecrawl.ts`, `src/lib/agent/pi-runner.ts`)
- **Daytona:** active cloud sandbox adapter via `@daytonaio/sdk` verified in live production runs on Vercel for isolated workspaces, file sync, and shell execution (`src/lib/partners/daytona.ts`, `src/lib/worker/experiment-worker.ts`)
- **Composio:** optional `composio_github` read-only GitHub context module via `@composio/core`; off by default until enabled and `COMPOSIO_API_KEY` is set (`src/lib/partners/composio.ts`, `src/lib/agent/pi-runner.ts`)
- **Mastra:** experiment preflight planning and post-run comparative synthesis outside the Pi agent loop via `@mastra/core` (`src/lib/partners/mastra.ts`, `src/lib/worker/experiment-worker.ts`)
- **Revyl:** optional `revyl_visual_verify` module and checked-in visual verification spec; off by default until enabled and `REVYL_API_KEY` is set (`verify.config.ts`, `src/lib/partners/revyl.ts`)
- **Supermemory:** optional `supermemory` module providing namespace-isolated (`exp:<id>:<role>`) project memory via `supermemory`; off by default until enabled and `SUPERMEMORY_API_KEY` is set (`src/lib/partners/supermemory.ts`, `src/lib/agent/pi-runner.ts`)
- **Sentry:** redacted error capture and partner call tracing via `@sentry/nextjs`; inactive until `SENTRY_DSN` is set (`src/lib/partners/sentry.ts`)
- **Instabox:** optional alternative VM sandbox adapter calling `api.instabox.sh`; off by default until selected and `INSTABOX_API_KEY` is set (`src/lib/partners/instabox.ts`, `src/lib/worker/experiment-worker.ts`)
- **Anchor Browser:** optional `anchor_browser` inspection module via `anchorbrowser`; off by default until enabled and `ANCHORBROWSER_API_KEY` is set (`src/lib/partners/anchorbrowser.ts`, `src/lib/agent/pi-runner.ts`)

## Log

### 2026-12-24 - 1546b36
Built Harness Lab V1 on the Next.js + TypeScript + Convex foundation. Implemented the authoritative Convex schema and reactive queries/mutations for versioned harnesses, tasks, paired experiments, runs, streaming events, and memory audit snapshots (`convex/schema.ts`, `convex/experiments.ts`). Built the unified modular Pi core runner (`@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, `@earendil-works/pi-schema`) with a clean 4-tool sequential baseline (`read`, `write`, `edit`, `bash`) and 9 toggleable harness modules (`src/lib/agent/pi-runner.ts`, `src/lib/modules/registry.ts`). Added isolated sandbox backends (`local-isolated`, Daytona, Instabox), partner adapters (Mastra, Supermemory, Anchor Browser, Firecrawl, Composio, Revyl, Sentry), three seeded coding challenges with independent hidden graders (`challenges/`, `graders/`), a server-side paired execution worker with cancellation and bounded concurrency (`src/lib/worker/experiment-worker.ts`), a runnable TypeScript harness exporter (`src/lib/export/harness-exporter.ts`), a clearly labeled recorded replay streamer (`src/lib/replay/recorded-experiment.ts`), and the side-by-side workstation UI (`src/components/HarnessLabApp.tsx`, `src/components/RunLane.tsx`, `src/components/HarnessBuilder.tsx`). Convex features: schema, tables, indexes, queries, mutations, realtime queries.

### 2026-12-24 - 9973048
Deployed Harness Lab to Vercel (`https://harness-lab-plum.vercel.app`) backed by Convex production (`https://colorful-narwhal-887.convex.cloud`). Fixed Vercel serverless `/api/readiness` bundling, added Next.js `after()` background execution, and fixed Daytona sandbox execution (`getWorkDir()`, native `fs.listFiles()`, and `/bin/sh` `codeRun` fallback). Verified a live Daytona + Anthropic (`claude-sonnet-4-6`) race on `react-kanban-bugfix`: both Baseline and Challenger passed 6/6 independent hidden checks, with Challenger finishing 8.83s faster (42.7s vs 51.6s) and slightly lower cost (\$0.0703 vs \$0.0722).

### 2026-12-24 - 7ce1f98
Added real-time metric streaming (`toolCalls`, `modelCalls`, total input tokens incl. prompt cache, output tokens, estimated cost, and live ticking elapsed clock) during active runs (`src/lib/agent/pi-runner.ts`, `src/lib/worker/experiment-worker.ts`, `src/components/RunLane.tsx`), plus a live interactive side-by-side UI preview comparison (`src/components/SideBySideUiPreview.tsx`) with an expandable Tool Calls & Live Trace Comparison toggle on top (`src/components/HarnessLabApp.tsx`, `convex/schema.ts`, `convex/experiments.ts`).

### 2026-12-24 - 99957a9
Redesigned Harness Lab into a refined 5-step studio wizard (1. Task including Custom Tasks with optional starter file & verification command -> 2. Model & Reasoning effort via Pi `thinkingLevel` -> 3. Harness 1 tools -> 4. Harness 2 tools & delta preview -> 5. Pure Comparison Arena only) with Plus Jakarta Sans + JetBrains Mono typography and clean monochrome surfaces (`src/app/layout.tsx`, `src/app/globals.css`, `src/components/HarnessLabApp.tsx`, `src/lib/worker/experiment-worker.ts`).

### 2026-12-24 - working tree
Fixed `context_compaction` middleware (`compactMessagesSafely` in `src/lib/agent/pi-runner.ts`) to compact by atomic assistant+toolResult turn groups so Anthropic never rejects compacted transcripts with orphaned `tool_use_id` 400 errors; hardened ESM export stripping in `src/components/SideBySideUiPreview.tsx` and added unit test coverage (`tests/harness-lab.test.ts`).
