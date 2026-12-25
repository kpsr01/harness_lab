# Hackathon log

- **Project:** Harness Lab
- **Event:** Build Break
- **What it does:** Two copies of the same coding agent do the same job, one of them with an extra tool; visitors guess which passed more checks, then see the grades, or set up and watch their own pair live.
- **Live app:** https://harness-lab-plum.vercel.app
- **Repo:** https://github.com/kpsr01/harness_lab
- **Frontend:** Vercel
- **Convex deployment:** https://colorful-narwhal-887.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, mastra, supermemory, anchorbrowser
- **Convex features:** schema, tables, indexes, queries, mutations, actions, scheduled functions, realtime queries
- **Auth:** Other (signed anonymous visitor sessions, so nobody has to sign in)
- **AI models:** claude-haiku-5-5 in every published run; also offered: claude-sonnet-5-6, claude-opus-5-6, and, with the visitor's own key and not yet run live, gpt-6.3-astra, gpt-6.2-sol, gpt-6.1-terra, gemini-helium, gemini-4-neon, gemini-3.8-flash
- **Started:** 2026-12-24T06:57:41Z
- **Last updated:** 2026-12-25T10:08:00Z

## Partner evidence

`convex/evidence.ts` decides, from events the worker stored after a real call, which services answered in a run. The run page shows that count for every finished pair.

- **Convex:** holds every run and streams each step to every open page, keeps the shared guess count, reserves run slots with leases, schedules auto-tune, and counts what each service did (`convex/schema.ts`, `convex/experiments.ts`, `convex/guesses.ts`, `convex/evolution.ts`, `convex/evidence.ts`).
- **Firecrawl:** the live docs tool. It searches and reads the web for the agent (`src/lib/partners/firecrawl.ts`, `src/lib/agent/pi-runner.ts`). [A run that used it](https://harness-lab-plum.vercel.app/?experiment=j572m50jf4c7hh4x5b577h7rfs8mqnk5).
- **Daytona:** gives each agent its own machine, and grades the code on another (`src/lib/partners/daytona.ts`, `src/lib/grader/runner.ts`).
- **Mastra:** the workflow that runs the two agents as a pair (`src/lib/partners/mastra.ts`, `src/lib/worker/experiment-worker.ts`).
- **Supermemory:** the project memory tool. It recalls and saves notes about past decisions (`src/lib/partners/supermemory.ts`, `src/lib/partners/prior-memory.ts`). [A run that used it](https://harness-lab-plum.vercel.app/?experiment=j57dwrwbsy7vaw17p4sct0hbn18mpxnk).
- **Anchor Browser:** the web browser tool. The agent opens its own page in a real browser and checks it at several screen sizes (`src/lib/partners/anchorbrowser.ts`, `src/lib/partners/anchor-cdp.ts`). [A run that used it](https://harness-lab-plum.vercel.app/?experiment=j576q1v0k84ycmf0c2y7g6309d8mqqgx).

Wired in but not set up in production, so not counted above: Sentry for redacted error capture (`src/lib/partners/sentry.ts`) and Instabox as another kind of machine (`src/lib/partners/instabox.ts`).

## The app today

- **Guess first.** The home page plays two recorded runs with the grades sealed. You guess, the grades open, and you see how everyone else guessed, live (`src/components/Showcase.tsx`, `src/components/Guess.tsx`, `convex/guesses.ts`).
- **See why.** Each run is drawn as smoke in a wind tunnel, from its stored steps: one line per check, one bump per step (`src/lib/trace/flow.ts`, `src/components/Tunnel.tsx`).
- **Run your own.** Pick a model, a job and a tool in one sentence. Both agents start from the same files and budget, and separate machines grade the code (`src/components/Builder.tsx`, `src/lib/grader/runner.ts`).
- **Auto-tune.** Convex schedules a search for the agent's best tools, then tests the winner on a job it has not seen (`convex/evolution.ts`).
- **Losses stay up.** Pairs where a tool failed, cost more or changed nothing are published next to the wins ([results and method](docs/JUDGE_EVIDENCE.md)).

## Log

Entries run oldest to newest, one per work session. The long version, with every measurement and failed attempt, is in [docs/BUILD_LOG.md](docs/BUILD_LOG.md).

### 2026-12-24 - 329cbf3
Built the first version: versioned agent setups, paired runs and a live event stream in Convex, and one agent runner with four base tools plus switchable modules (`convex/schema.ts`, `convex/experiments.ts`, `src/lib/agent/pi-runner.ts`). Deployed it to Vercel and Convex, and fixed the Daytona file and shell calls that only broke there. In the first live pair both agents passed 6 of 6 checks. Added per-agent model choice and took out two partner adapters that were not needed. Convex features: schema, indexes, queries, mutations, realtime queries.

### 2026-12-24 - 2adb766
Moved grading off the agents' machines: a second Daytona machine without credentials runs the checks, some of them in Chromium. Added private read tokens, a worker token that Convex checks on every write, run leases with a scheduled cleanup, and visitor model keys that live only for one request (`convex/workerAuth.ts`, `src/lib/security/provider-keys.ts`). The rollout found three deployment faults, all fixed. Convex features: internal mutations, scheduled functions.

### 2026-12-24 - c5aa13e
Added auto-tune, a study that Convex schedules step by step (`convex/evolution.ts`), and removed the sign-in for visitors. Then ran controlled pairs in production, one tool changed at a time:

- **Live docs (Firecrawl), three pairs:** 2 of 6 checks became 6 of 6 each time. Median time went from 17.1s to 43.0s, and model cost from $0.0027 to $0.0129. The plain agent's machine could not open the site it needed, so this is access against no access.
- **Project memory (Supermemory), one pair:** 3 of 6 became 6 of 6, with a made-up archive of three past decisions that is labeled as such.
- **Browser (Anchor), one pair:** both passed 6 of 6, but the browser call failed with HTTP 401. A second try got a 403.
- **Auto-tune, one study:** the setup that won training cost 17.6% more on the unseen job, so it is marked as regressed.

These are single runs or small sets, not statistics.

### 2026-12-24 - 94089e0
Replaced the failing browser call with ordinary Anchor sessions driven over the Chrome DevTools Protocol (`src/lib/partners/anchorbrowser.ts`, `src/lib/partners/anchor-cdp.ts`), and it worked in production: three page inspections, with no gain in checks or speed. Added a checkout job graded at five screen widths. In a first try the browser failed and the agent fell back to a local one, which also exposed a race in publishing the preview. After the fix, both agents passed 9 of 9, and the one with the browser took 15.0s instead of 38.3s. Another pair found the newer browser mode one check worse, 9 of 10 against 10 of 10.

### 2026-12-25 - 076dc6c
Reworked the comparison screen twice and added two visual jobs with their own Chromium graders: an event page to build and a clinic page to make accessible (`docs/UI_FORGE_BENCHMARKS.md`). Run clocks now tick from the stored start time instead of waiting for the next event.

### 2026-12-25 - 52473ac
The app had grown into a control panel, and visitors had to hunt for the point. Rebuilt it around one question: which agent passed more checks? Added two tables, a mutation that keeps the first guess per browser and only takes published, finished runs, and a live total that every open page shares (`convex/guesses.ts`). Added the wind tunnel picture and the one-sentence setup. Removed about 6,000 lines of panels and two adapters that never ran in production. The agent runner, graders, budgets and published results did not change.

### 2026-12-25 - 608a3e9
Released the rebuild with its Convex functions and checked the public site in a browser. A test guess was stored and counted, and a second one from the same browser was not. One new pair ran from the public page with no sign-in: 2 of 6 checks in 9.6s for the plain agent, 6 of 6 in 36.2s with live docs. The check found four small faults, all fixed within the hour.

### 2026-12-25 - ba9a624
The list of services behind a run used to be counted in the browser, so it kept changing while a long run was still loading. Moved the rule and the count into a Convex query that reads the stored events, with the same access check as the run itself (`convex/evidence.ts`, `src/components/RunView.tsx`, `tests/evidence.test.ts`). The run page now shows what each service did, how often it failed, and a link to the code that calls it. Removed an unused package, and shortened this log.

### 2026-12-25 - 7d535c2
Checked the released app again and ran the browser and memory examples live once each. Browser: both agents passed 9 of 9 checks, in 33.8s without it and 15.2s with it. Memory: 3 of 6 checks without it, 6 of 6 with it. Reading the steps of the three docs pairs showed something the page had not said: the plain agent's machine could not open the site it needed. The home page, the run pages, the video and the results document now say so (`src/lib/modules/examples.ts`, `docs/JUDGE_EVIDENCE.md`). Also fixed a live clock that kept counting while an agent's code was being graded, and tabs that ran off the side of a phone screen (`src/components/Tunnel.tsx`, `src/app/globals.css`). The web browser example now comes first, because both agents had a fair chance at that job. The demo video and screenshots were remade from the live site to match (`public/demo`).
