# Harness Lab

An interactive laboratory for designing, running, and evaluating coding-agent harnesses side by side — built for **Convex Build Break (Week 2)**.

Start with a minimal **Pi core** (`@earendil-works/pi-agent-core`) baseline (1 model, fixed short prompt, 4 tools: `read`, `write`, `edit`, `bash`, sequential execution), fork it into a challenger, toggle modular tools/middleware, race both agents in isolated sandboxes, inspect live Convex-streamed telemetry, verify outcomes with independent hidden graders, and export the winning harness as runnable TypeScript.

## Architecture & Partner Stack

- **Convex** (`convex/schema.ts`, `convex/experiments.ts`): Authoritative backend for versioned harnesses, tasks, experiments, runs, real-time streaming events (`useQuery`), live preview snapshots, and memory audit snapshots.
- **Pi Core** (`src/lib/agent/pi-runner.ts`): Single modular runtime using `@earendil-works/pi-agent-core`, `@earendil-works/pi-ai`, and `@earendil-works/pi-schema` with 4 baseline tools plus 12 toggleable modules (**Plan Mode**, **`/goal` Mode**, **Code Search**, **Atomic Multi-Edit**, **Diff Self-Review**, **Read-Before-Edit Guard**, **Self-Verification Loop**, **Parallel Tools**, **Context Compaction**, **Anchor Browser**, **Firecrawl Docs**, and **Supermemory**).
- **Daytona** (`src/lib/partners/daytona.ts`): Default isolated coding sandboxes via `@daytonaio/sdk` (falls back honestly to `local-isolated` when `DAYTONA_API_KEY` is unset).
- **Mastra** (`src/lib/partners/mastra.ts`): Experiment lifecycle preflight & comparative synthesis outside the Pi agent loop (`@mastra/core`).
- **Supermemory** (`src/lib/partners/supermemory.ts`): Namespace-isolated (`exp:<id>:<role>`) persistent project memory via `supermemory`, with warm-mode Session 1 ADR seeding.
- **Anchor Browser** (`src/lib/partners/anchorbrowser.ts`, `src/app/api/preview/[runId]/route.ts`): Live headless Chromium DOM, computed CSS, and console inspection against each run's live preview URL.
- **Firecrawl** (`src/lib/partners/firecrawl.ts`): Live JS-rendered external documentation scraping & search as clean Markdown via `@mendable/firecrawl-js`.
- **Instabox** (`src/lib/partners/instabox.ts`): Alternative VM backend (`api.instabox.sh`) for infrastructure comparisons.
- **Sentry** (`src/lib/partners/sentry.ts`): Redacted error capture and partner call tracing via `@sentry/nextjs`.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start Convex dev backend:
   - Local anonymous backend (no account required):
     ```bash
     CONVEX_AGENT_MODE=anonymous npx convex dev
     ```
   - Or link your Convex cloud deployment:
     ```bash
     npx convex login
     npx convex dev
     ```
3. Configure `.env.local` (copy variable names from `.env.example`):
   - Add at least one LLM key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`) for live Pi runs.
   - Add partner keys (`DAYTONA_API_KEY`, `SUPERMEMORY_API_KEY`, `FIRECRAWL_API_KEY`, `ANCHORBROWSER_API_KEY`, `INSTABOX_API_KEY`, `SENTRY_DSN`).
4. Start Next.js in a second terminal:
   ```bash
   npm run dev
   ```
5. Open the app and click **Launch Live Race** (with an LLM key configured) or **Recorded Replay** (clearly labeled backup that streams an authentic paired run through live Convex subscriptions).

## Verification & Scripts

- `npm test` — Run Vitest end-to-end tests (Pi core baseline vs. challenger in isolated sandboxes + independent hidden graders)
- `npm run typecheck` — TypeScript check
- `npm run build` — Production Next.js build

## Demo Script (2 Minutes)

1. Open Harness Lab and show the **Config Diff Strip** comparing **Pi Minimal Baseline** (4 tools, sequential) vs. **Challenger** (`Parallel Tools`, `Plan Tool`, `Verify Loop`).
2. Click **Partners** to show live server-side credential readiness (no simulated integrations).
3. Select **Fix React Kanban UI Clipping & State Bugs** and click **Launch Live Race** (or **Recorded Replay** if running offline without LLM keys).
4. Watch both lanes stream live via Convex `useQuery` subscriptions: tool calls, terminal output, file diffs, and independent hidden grader checks (`6/6` vs `3/6`).
5. Click **Export** to inspect and download the winning Challenger as standalone runnable TypeScript (`*.harness.ts`) + `harness.config.json`.
