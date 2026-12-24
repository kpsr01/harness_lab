# Harness Lab — Agent Wind Tunnel

**A live experimental workstation for designing coding-agent harnesses.**

Freeze the model and repo snapshot. Add a single tool, memory layer, or runtime policy. Watch two Pi-core agents work in parallel, compare verified outcomes, inspect the evidence, then refine and rerun. Built for **Convex Build Break Week 2**.

[Live app](https://harness-lab-plum.vercel.app/) · [Experiment design and earlier run evidence](docs/EXPERIMENT_DESIGN.md) · [Deployment checklist](docs/DEPLOYMENT_CHECKLIST.md)

## What to explore

- **Experiment Arena:** task and control/challenger blueprints, module selection, live comparison, advanced configuration, and published experiment history.
- **Harness X-Ray:** synchronized recorded or live execution timelines, partner/error/repetition evidence, and an evidence-based suggestion for the next single-variable experiment.
- **Comparison debrief:** deterministic result summary with links into the trace; operators can optionally request one bounded AI interpretation of the sanitized evidence. Not a causal judge and not a substitute for deterministic grading.
- **Ablation study:** a three-pair repeat sequence with identical task/model/settings and a single module change, explicit operator cost bounds, medians, ranges, and incomplete-trial reporting.
- **Bring your own model keys:** OpenAI and Gemini inputs on the Models step. An operator can race both providers simultaneously, with request-scoped API keys that are not persisted or exported. API billing is separate from consumer subscriptions.
- **Public pinned GitHub code:** choose a small public repo and full commit SHA as a custom starting snapshot. Both agents get the same archive; strict size/type/path checks and no local backend. Custom runs stay private.
- **Cross-session memory:** select an authorized private previous live run with actual memory writes, and test a related held-out task in a new role-isolated namespace. A synthetic archive mode is separately labeled. Live provider smoke testing remains necessary.
- **Portable harness:** export the actual selected compatible configuration and shared Pi runtime for use in a fresh Daytona sandbox. An old configuration exported against a newer engine is not bit-for-bit historical reproduction.

## Architecture and partner integration

| Partner | Product role |
| --- | --- |
| Convex | Harness versions, tasks, paired runs, real-time traces, transactional launch limits, leases, cancellation and optional debrief records |
| Daytona | Fresh remote coding workspaces and separate credential-free grading workspaces |
| Firecrawl | Live external documentation search and retrieval module |
| Anchor Browser | Deterministic remote browser inspection module |
| Supermemory | Isolated project memory with authenticated same-role prior-run transfer, verified recall and separately labeled seeded ADR fallback |
| Mastra | Workflow for real paired execution and comparison synthesis, outside the Pi runtime |
| Sentry | Optional redacted error capture and operation tracing |
| Instabox | Optional alternate VM backend; configuration and live validation required |
| WorkOS | Optional AuthKit operator login, limited to explicitly allowlisted identities |

Partner configuration and successful runtime evidence are distinct. The current production deployment was originally verified with Convex, Daytona and Firecrawl; other new/updated adapters require their own live smoke test. Never count a credential flag or dependency alone as a successful integration.

All harnesses use the same Pi core runner with a minimal four-tool baseline: `read`, `write`, `edit`, `bash`. Optional modules cover planning, persistence, parallel tools, code search, batch edits, diff review, read-before-edit, verification, compaction, browser access, docs retrieval and project memory.

## Quick start

```bash
npm ci
npm run typecheck
npm test
npm run build
```

For local development, create or link a **development** Convex deployment using the approved CLI environment. Copy variable names from `.env.example` into `.env.local`. Configure your server-only operator and worker secrets, the matching Convex worker secret, one LLM, and remote provider credentials for live launches. Set `HARNESS_LAB_ALLOW_LOCAL=1` only in trusted offline development; it is not true isolation and cannot be used in hosted production.

Run `npm run dev`. Guests can view a curated, recorded genuine live experiment without creating a run or incurring model charges. Operators can start new bounded experiments.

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
2. Show the real original Firecrawl race (0/6 vs 6/6). Expand the visual debrief and click a source trace event. Explain that four modules differed in that historical run, so it motivates rather than proves the proposed ablation.
3. With a configured operator, launch a fresh single-module race or a bounded three-pair study. Watch both event streams and the verification.
4. Promote a candidate to the next control and export its real harness.

See [experiment research and methodology](docs/EXPERIMENT_DESIGN.md) for references, limitations and actual original deployment measurements. Refresh `hackathon.md` only with demonstrated results.
