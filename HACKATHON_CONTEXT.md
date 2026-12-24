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

## 5. Integrations Status (Verified vs. Planned)

### Verified in Repository (Active Code/Config)
- **`convex` (Convex):** Authoritative schema (`convex/schema.ts`), 12 indexes, queries/mutations (`convex/experiments.ts`), and live `useQuery` subscriptions (`src/components/HarnessLabApp.tsx`).
- **`mastra` (Mastra):** Active experiment preflight planning and comparative synthesis outside the Pi agent loop (`src/lib/partners/mastra.ts`).

### Wired Optional Adapters (Real SDKs in Source; Awaiting API Keys for Live Calls)
- **`daytona` (Daytona):** `@daytonaio/sdk` sandbox & preview adapter (`src/lib/partners/daytona.ts`) — requires `DAYTONA_API_KEY`; falls back honestly to `local-isolated`.
- **`supermemory` (Supermemory):** `supermemory` v5 namespace-isolated memory adapter (`src/lib/partners/supermemory.ts`) — requires `SUPERMEMORY_API_KEY`.
- **`anchorbrowser` (Anchor Browser):** `anchorbrowser` v1 inspection adapter (`src/lib/partners/anchorbrowser.ts`) — requires `ANCHORBROWSER_API_KEY`.
- **`firecrawl` (Firecrawl):** `@mendable/firecrawl-js` docs scrape/search adapter (`src/lib/partners/firecrawl.ts`) — requires `FIRECRAWL_API_KEY`.
- **`composio` (Composio):** `@composio/core` read-only GitHub context adapter (`src/lib/partners/composio.ts`) — requires `COMPOSIO_API_KEY`.
- **`revyl` (Revyl):** Checked-in `verify.config.ts` and visual verification adapter (`src/lib/partners/revyl.ts`) — requires `REVYL_API_KEY`.
- **`instabox` (Instabox):** Alternative VM backend calling `api.instabox.sh` (`src/lib/partners/instabox.ts`) — requires `INSTABOX_API_KEY`.
- **`sentry` (Sentry):** `@sentry/nextjs` redacted error capture and partner tracing (`src/lib/partners/sentry.ts`) — requires `SENTRY_DSN`.

## 6. Current Setup Status

- **Application:** Harness Lab V1 built on Next.js (`16.5.3`), React (`19.3.1`), TypeScript (`5.9.3`), Convex (`1.52.0`), and Pi core (`@earendil-works/pi-agent-core@1.11.0`, `@earendil-works/pi-ai@1.11.0`, `@earendil-works/pi-schema@1.11.0`).
- **Challenges & Hidden Graders:** 3 seeded challenges (`challenges/`) with independent hidden evaluators (`graders/`): `react-kanban-bugfix`, `webhook-verifier-docs`, and `react-kanban-memory-followup`.
- **Convex local dev:** Local anonymous backend configured (`http://127.0.0.1:3210`, schema + 12 indexes pushed).
- **Repo hygiene:** Local Git initialized on `main` (uncommitted, no remote, nothing pushed or deployed).

## 7. Blockers & User Actions Needed

1. **Product & partner selection:** Decide the application idea and which official Build Break partners to integrate meaningfully.
2. **Convex cloud account & deployment:** Local anonymous backend (`127.0.0.1:3210`) works for local dev, but shipping requires authenticating with Convex (`npx convex login`) and deploying a real cloud deployment (`npx convex deploy`).
3. **Public GitHub repository:** Create a public GitHub repo, add it as `origin`, and commit/push code before submission.
4. **Public live frontend URL:** Deploy the Next.js frontend (e.g., Vercel or Convex static hosting) connected to the production Convex deployment.
5. **Partner credentials:** Obtain API keys / claim participant credits (Daytona, Photon, Anchor Browser, and any other selected partners) and configure them in `.env.local` and Convex environment variables (`npx convex env set`).
6. **Event registration & submission:** Register via Luma (`https://luma.com/convex-h7da?tk=rPqMDR`) and submit on `https://buildbreak.sh/` before Dec 27 at 11:59 PM PT (Dec 28, 1:29 PM IST).
