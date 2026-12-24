# Harness Lab — Agent Wind Tunnel

**The wind tunnel for coding agents. Design, compare and evolve harnesses using real evidence.**

Freeze the model and repo snapshot. Add a single tool, memory layer, or runtime policy. Watch two Pi-core agents work in parallel, compare verified outcomes, inspect the evidence, then refine and rerun. Built for **Convex Build Break Week 2**.

[Live app](https://harness-lab-plum.vercel.app/) · [Experiment design and earlier run evidence](docs/EXPERIMENT_DESIGN.md) · [Deployment checklist](docs/DEPLOYMENT_CHECKLIST.md)

## Start here: real, inspectable results

![Recorded single-module Supermemory comparison showing 3/6 versus 6/6 independent checks](public/demo/single-module-proof.png)

[Watch the 80-second recorded product demo](https://harness-lab-plum.vercel.app/demo/harness-lab.mp4) · [Download the gallery screenshot](public/demo/gallery.png)

- [Supermemory single-module comparison](https://harness-lab-plum.vercel.app/?experiment=j57dwrwbsy7vaw17p4sct0hbn18mpxnk): 3/6 → 6/6 checks, same Haiku model and frozen task. A seeded synthetic ADR archive was indexed and recalled via Supermemory; this is not real prior-session transfer.
- **Three Firecrawl-only pairs:** [1](https://harness-lab-plum.vercel.app/?experiment=j572m50jf4c7hh4x5b577h7rfs8mqnk5), [2](https://harness-lab-plum.vercel.app/?experiment=j574n0bwrq39w5a7y00g7zm4nx8mpv2m), [3](https://harness-lab-plum.vercel.app/?experiment=j575af8rb9cd6ks044vjp6w7058mpfxa). 6/18 → 18/18 checks at higher time and cost; no statistical significance claimed.
- [Published Evolution study](https://harness-lab-plum.vercel.app/?evolution=k1709zpkq1qbw7mt5wbm0qbpk18mqs61): two training trials accepted/rejected modules based on real independent measurements and a separate holdout caught an efficiency regression. All outcomes are included.
- [Complete benchmark evidence](docs/JUDGE_EVIDENCE.md): measured pairs, costs, evaluator details, partner verification, and limitations.

## What to explore

- **Evolution Lab:** trigger a durable, budgeted, evidence-guided search through approved harness modules. Each generation is an actual paired run; observe branching lineage, accepted/rejected changes, cost/time Pareto front and a separate frozen queue holdout. Close the browser without losing the study. Optionally publish a sanitized completed summary.
- **Context Microscope:** compare per-turn context growth, categorized serialized bytes, provider-reported input, output, cache and reasoning token totals, and compaction deltas. Category byte counts are not exact token attribution.
- **Tunable modules:** adjust supported, range-checked options (goal retries, context compaction, retrieval limits, browser viewport) and export the effective configuration.
- **Frozen benchmark pack:** six seeded challenges, including a compact original reproduction of a real open-source duplicate-credit bug, multi-file configuration navigation and a separate worker-queue transfer test. [Provenance and frozen hashes](docs/benchmark-pack.md).

- **Experiment Arena:** task and control/challenger blueprints, module selection, live comparison, advanced configuration, and published experiment history.
- **Harness X-Ray:** synchronized recorded or live execution timelines, partner/error/repetition evidence, and an evidence-based suggestion for the next single-variable experiment.
- **Comparison debrief:** deterministic result summary with links into the trace; visitors can optionally request one bounded AI interpretation of the sanitized evidence. Not a causal judge and not a substitute for deterministic grading.
- **Ablation study:** a three-pair repeat sequence with identical task/model/settings and a single module change, explicit experiment budget, medians, ranges, and incomplete-trial reporting.
- **Bring your own model keys:** OpenAI and Gemini inputs on the Models step. A visitor can race both providers simultaneously, with request-scoped API keys that are not persisted or exported. API billing is separate from consumer subscriptions.
- **Public pinned GitHub code:** choose a small public repo and full commit SHA as a custom starting snapshot. Both agents get the same archive; strict size/type/path checks and no local backend. Custom runs stay private.
- **Cross-session memory:** select an authorized private previous live run with actual memory writes, and test a related held-out task in a new role-isolated namespace. A synthetic archive mode is separately labeled. Live provider smoke testing remains necessary.
- **Portable harness:** export the actual selected compatible configuration and shared Pi runtime for use in a fresh Daytona sandbox. An old configuration exported against a newer engine is not bit-for-bit historical reproduction.

## Architecture and partner integration

| Partner | Product role |
| --- | --- |
| Convex | Harness versions, tasks, paired runs, real-time traces, transactional launch limits, leases, cancellation and optional debrief records |
| Daytona | Fresh remote coding workspaces and separate credential-free grading workspaces |
| Firecrawl | Live external documentation search and retrieval module |
| Anchor Browser | Native CDP cloud browser, optional DOM code mode for the isolated live preview |
| Supermemory | Isolated project memory with authenticated same-role prior-run transfer, verified recall and separately labeled seeded ADR fallback |
| Mastra | Workflow for real paired execution and comparison synthesis, outside the Pi runtime |
| Sentry | Optional redacted error capture and operation tracing |
| Instabox | Optional alternate VM backend; configuration and live validation required |
| WorkOS | Optional AuthKit admin login, limited to explicitly allowlisted identities |
| Composio | Optional configured admin-only GitHub issue intake via documented read-only proxy and explicit allowlist |

Partner configuration and successful runtime evidence are distinct. Convex, Daytona, Firecrawl, Mastra, Supermemory and Anchor Browser have successful public runtime evidence. Anchor initially returned HTTP 401 and 403; the supported direct CDP integration subsequently performed three real DOM/CSS inspections. Other optional adapters are not live-verified. Never count credential presence or a dependency alone as a successful integration.

For browser ablations, enable Anchor Browser in both lanes and change only **Module parameters → Browser mode**: Normal snapshot or DOM code mode (model-authored JavaScript on the sandboxed task preview, not arbitrary server execution). The same remote browser, task, and independent evaluator are used; speed/cost are measured, not assumed.

All harnesses use the same Pi core runner with a minimal four-tool baseline: `read`, `write`, `edit`, `bash`. Optional modules cover planning, persistence, parallel tools, code search, batch edits, diff review, read-before-edit, verification, compaction, browser access, docs retrieval and project memory.

## Quick start

```bash
npm ci
npm run typecheck
npm test
npm run build
```

For local development, create or link a **development** Convex deployment using the approved CLI environment. Copy variable names from `.env.example` into `.env.local`. Configure your server-only worker secret in both Next.js and Convex, the trusted HTTPS app origin for scheduled Evolution callbacks, one LLM and remote provider credentials. Optional admin secret is only for private integrations. Set `HARNESS_LAB_ALLOW_LOCAL=1` only in trusted offline development; it is not true isolation and cannot be used in hosted production.

Run `npm run dev`. Visitors can inspect recordings without spending model credits, or start real comparisons and Evolution studies with an automatically issued signed visitor session. No access token or sign-in is required for these workflows. Run/model budgets and existing sandbox/concurrency safety controls still apply, with no added visitor daily quota. Personal credentials remain request-scoped and private runs remain access-controlled.

Read [the paired deployment checklist](docs/DEPLOYMENT_CHECKLIST.md) before deploying this update; the app and Convex functions must be upgraded together.

## Benchmark integrity

- Frozen task manifest, checked starting snapshot, provider/model settings, effective module options, budgets and evaluator version.
- Independent verification in a separate credential-free grading environment. Seeded grader source is public; this is not a tamper-proof adversarial benchmark.
- New Kanban evaluator uses actual Chromium rendering, geometry/contrast and interaction assertions. Browser setup failure is explicit failed/incomplete evidence, not a CSS-regex fallback.
- Custom tasks without a verification command are ungraded. A custom command inside the workspace has weaker independence than the seeded verification workflow.
- Earlier production runs remain historical observations; recorded replay is a read of the original run, not a new experiment. Different grader versions must not be pooled.
- Model cost estimates omit other provider/infrastructure charges unless explicitly measured. Single observations and multi-variable comparisons do not establish causal or statistical superiority.

Run `HARNESS_LAB_REQUIRE_BROWSER=1 npm test` on a machine with a working Playwright Chromium runtime to require the full visual tests. `HARNESS_LAB_CHROMIUM_PATH` can specify a trusted local executable.

## Suggested judge demo

1. Open the arena with the minimal control and a challenger. Select one module and view the config difference.
2. Open the featured Supermemory single-module run (3/6 vs 6/6), inspect the independent checks and trace events, and explain the labeled synthetic archive. Compare the three separate Firecrawl-only pairs from the evidence table; the older multi-variable run is historical evidence only.
3. Open the public Evolution study, inspect its accepted/rejected module lineage and held-out regression, then launch a fresh seeded pair if desired. Watch both event streams and the verification.
4. Promote a candidate to the next control and export its real harness.

See [experiment research and methodology](docs/EXPERIMENT_DESIGN.md) for references, limitations and actual original deployment measurements. Refresh `hackathon.md` only with demonstrated results.

See [Evolution deployment and interpretation](docs/EVOLUTION_LAB.md) and [partner evidence](docs/PARTNER_EVIDENCE.md).
