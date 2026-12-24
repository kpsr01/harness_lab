# Convex Build Break — Week 2 Context

Reference brief for the next coding thread. All competition facts below were verified on 2026-12-24 from `https://buildbreak.sh/` and `https://github.com/waynesutton/buildbreak`.

## 1. Event & Deadlines

- **Event:** Convex Build Break (`https://buildbreak.sh/`)
- **Organizer repo:** `https://github.com/waynesutton/buildbreak`
- **Registration:** `https://luma.com/convex-h7da?tk=rPqMDR`
- **Full event window:** Dec 14, 2026 (9:00 AM PT) – Jan 15, 2027 (5:00 PM PT)
- **Target window — Week 2:**
  - Opens: Dec 21, 2026 at 9:00 AM PT (`2026-12-21T17:00:00Z`)
  - Closes: **Dec 27, 2026 at 11:59 PM PT** (`2026-12-28T08:00:00Z` / **Dec 28, 2026 at 1:29 PM IST**)
- **Winners announced:** Jan 22, 2027

## 2. Verified Rules

- **New app only:** Must be started on or after Dec 14, 2026. The organizer scanner inspects Git history and flags pre-Dec 14 commits or `before Build Break` entries.
- **Required stack:** Convex plus **at least one other official Build Break partner** verified in actual checked-in source code or configuration.
- **Team size:** Solo or maximum 2-person team.
- **Submission cadence:** One submission per person/team per week. Submissions can be edited on `https://buildbreak.sh/` until the weekly window closes.
- **Submission requirements:**
  - Working public live URL (HTTP reachability is scanned).
  - Public GitHub repository URL (repo visibility and source files are scanned).
  - `hackathon.md` at project root is recommended (not mandatory), parsed by both the AI scanner and human judges. Keep it accurate using `.agents/skills/buildbreak/SKILL.md`.
- **Eligibility:** 18+, not an employee (or immediate family) of Convex or a participating partner, excluding jurisdictions where US or local law prohibits prize events (including Quebec and OFAC-listed regions).

## 3. Judging Priorities & Strategy

Human judges select the winners. The organizer repo (`convex/aiScanner.ts`) publishes the automated AI screening rubric and weights:

| Criterion | Weight | What Matters |
|---|---:|---|
| **Stack integration** | **35%** | Deep, real Convex usage (schema, indexes, queries, mutations, actions, components, etc.) + meaningful verified Build Break partner integrations in application code (`app_code` outweighs `build_tooling`). Never claim unimplemented partners. |
| **Originality / Idea** | **25%** | Distinctive, genuinely useful product concept. |
| **Quality** | **25%** | Visually impressive UI, functional reliability, clean code, working live deployment. |
| **Submission** | **15%** | Live URL returning HTTP 200, public GitHub repo, clear summary/README, accurate `hackathon.md`, demo screenshot/video. |

**Automated red flags to avoid:**
- Commits predating Dec 14, 2026
- Private or unreachable GitHub repo
- Live URL returning an HTTP error
- Claiming a partner on the submit form or in `hackathon.md` without real source/config proof
- Leaking secrets, real `.env` values, or personal email addresses into `hackathon.md`

**Strategy:** Build a visually impressive, genuinely functional product and maximize **meaningful, real** partner integrations in source code. Never fabricate or over-claim integrations.

## 4. Official Build Break Partners (17 Total)

Source of truth: `.agents/skills/buildbreak/references/partners.md`. Use these exact `id` values in `hackathon.md` and on the submit form.

| ID | Partner | Site | Docs | Agent Docs |
|---|---|---|---|---|
| `convex` | Convex | https://www.convex.dev | https://docs.convex.dev | https://docs.convex.dev/ai/overview |
| `workos` | WorkOS | https://workos.com | https://workos.com/docs | https://workos.com/docs/agent.txt |
| `firecrawl` | Firecrawl | https://firecrawl.dev | https://docs.firecrawl.dev | https://docs.firecrawl.dev/ai-onboarding |
| `daytona` | Daytona | https://daytona.io | https://www.daytona.io/docs | https://www.daytona.io/docs/en/agent-skills |
| `treg` | Treg | https://treg.to | https://treg.to/docs | https://treg.to/skill.md |
| `photon` | Photon | https://photon.codes | https://photon.codes/docs | https://photon.codes/docs/skill.md |
| `composio` | Composio | https://composio.dev | https://docs.composio.dev | https://docs.composio.dev/docs/agent-setup |
| `mastra` | Mastra | https://mastra.ai | https://mastra.ai/docs | https://mastra.ai/docs/develop |
| `assemblyai` | AssemblyAI | https://www.assemblyai.com | https://www.assemblyai.com/docs | https://www.assemblyai.com/docs/coding-agent-prompts |
| `revyl` | Revyl | https://revyl.com | https://docs.revyl.com | https://docs.revyl.com/agents/skills |
| `supermemory` | Supermemory | https://supermemory.ai | https://supermemory.ai/docs | https://supermemory.ai/docs/agents-and-mcp |
| `entire` | Entire | https://entire.com | https://docs.entire.com | https://docs.entire.com/learn/skills-overview |
| `sentry` | Sentry | https://sentry.io | https://docs.sentry.io | https://docs.sentry.io/ai/agent-setup/get-started |
| `instabox` | Instabox | https://instabox.sh | https://instabox.sh/docs | https://instabox.sh/llms.txt |
| `hedra` | Hedra | https://www.hedra.com | https://www.hedra.com/docs | https://www.hedra.com/docs/llms.txt |
| `anchorbrowser` | Anchor Browser | https://anchorbrowser.io | https://docs.anchorbrowser.io/ | https://docs.anchorbrowser.io/skill.md |
| `gitcafe` | Git Cafe | https://git.cafe/ | https://git.cafe/docs | https://git.cafe/docs/agent-workflows.md |

*Participant credits note (from `buildbreak.sh`):* Daytona, Photon, and Anchor Browser email credits to every builder upon event signup.

## 5. Original V1 Integrations Status (Source / Configuration at Dec 24 Audit)

### Verified in Repository (Active Code/Config)
- **`convex` (Convex):** Authoritative schema (`convex/schema.ts`), 12 indexes, queries/mutations (`convex/experiments.ts`), and live `useQuery` subscriptions (`src/components/HarnessLabApp.tsx`).
- **`daytona` (Daytona):** `@daytonaio/sdk` isolated coding sandbox backend (`src/lib/partners/daytona.ts`) — verified live on Vercel.
- **`mastra` (Mastra):** Active experiment preflight planning and comparative synthesis outside the Pi agent loop (`src/lib/partners/mastra.ts`).
- **`supermemory` (Supermemory):** `supermemory` v5 namespace-isolated memory adapter & warm ADR seeding (`src/lib/partners/supermemory.ts`, `src/lib/worker/experiment-worker.ts`).
- **`anchorbrowser` (Anchor Browser):** `anchorbrowser` v1 live Chromium inspection against `/api/preview/[runId]` (`src/lib/partners/anchorbrowser.ts`, `src/app/api/preview/[runId]/route.ts`).
- **`firecrawl` (Firecrawl):** `@mendable/firecrawl-js` live JS-rendered docs scrape/search adapter (`src/lib/partners/firecrawl.ts`).

### Optional Unconfigured Adapters (Real SDKs in Source; Off Until Env Vars Are Set)
- **`instabox` (Instabox):** Alternative VM backend calling `api.instabox.sh` (`src/lib/partners/instabox.ts`) — requires `INSTABOX_API_KEY`.
- **`sentry` (Sentry):** `@sentry/nextjs` redacted error capture and partner tracing (`src/lib/partners/sentry.ts`) — requires `SENTRY_DSN`.

## 6. Current Setup and Deployment Status

- Application: Harness Lab — Agent Wind Tunnel, Next.js + React + TypeScript + Pi core. Public repository and Vercel live site established on Dec 24, 2026.
- Public repo: https://github.com/kpsr01/harness_lab
- Existing live app: https://harness-lab-plum.vercel.app/
- Existing Convex backend: https://colorful-narwhal-887.convex.cloud
- Initial audited deployed commit: `fcddb29b6804fd7c580aef6ace3498aefa70381a`. All 11 original commits are dated Dec 24.
- Five live paired experiments and four replay records were observed during the Dec 24 audit. In one live Firecrawl specification comparison, the baseline scored 0/6, challenger 6/6. Multiple harness variables changed. The original Kanban pair scored 6/6 both sides with different speed. No live memory events were observed and the latest inspected Anchor attempts errored.
- The competition upgrade adds an arena, evidence-linked debrief/X-Ray, ablation, secured operator execution, browser-based grading and other audited changes. See `hackathon.md` and the deployment checklist for actual verification status; do not equate working source or dependency with a deployed partner success.

## 7. Remaining Setup and Submission

1. Coordinate the upgraded Convex functions and Next.js deployment using the existing authenticated accounts; see [deployment checklist](docs/DEPLOYMENT_CHECKLIST.md).
2. Configure independent server-only worker and operator access secrets, trusted app origin, and optional WorkOS AuthKit. Never share secrets publicly.
3. Perform bounded live smoke tests with authorized partner/model credits, including updated browser and memory modules; verify real event and grader evidence. Update actual partner status and commit references in `hackathon.md`.
4. Confirm Luma registration and eligibility, prepare a concise demo recording and submit on https://buildbreak.sh/ before Dec 27 at 11:59 PM PT (Dec 28, 1:29 PM IST). Do not present scripted or hypothetical results as measured facts.
