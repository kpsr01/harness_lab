# Harness Lab

**Guess what one extra tool does to a coding agent.**

Two copies of the same agent get the same job. One of them also gets a tool: live docs, a web browser, or a memory of past decisions. Watch both work, guess which one passes more checks, then see the grades.

[Open the app](https://harness-lab-plum.vercel.app/) (no sign-in) · [Watch the 57-second video](https://harness-lab-plum.vercel.app/demo/harness-lab.mp4) · [Results and how we test](docs/JUDGE_EVIDENCE.md) · [Build log](hackathon.md)

![Harness Lab](public/demo/gallery.png)

Built for Convex Build Break, Week 2.

## Why

People add tools to coding agents and hope. Harness Lab changes one thing at a time and measures it, and the answer is often a surprise:

| One extra tool | Checks passed | Time | Model cost |
| --- | --- | --- | --- |
| [Live docs, Firecrawl](https://harness-lab-plum.vercel.app/?experiment=j572m50jf4c7hh4x5b577h7rfs8mqnk5) | 2 of 6 → 6 of 6 | 16.0s → 47.3s | $0.0027 → $0.0102 |
| [A web browser, Anchor Browser](https://harness-lab-plum.vercel.app/?experiment=j576q1v0k84ycmf0c2y7g6309d8mqqgx) | 9 of 9 → 9 of 9 | 38.3s → 15.0s | $0.0030 → $0.0020 |
| [Project memory, Supermemory](https://harness-lab-plum.vercel.app/?experiment=j57dwrwbsy7vaw17p4sct0hbn18mpxnk) | 3 of 6 → 6 of 6 | 17.3s → 15.3s | $0.0026 → $0.0028 |

Each row is one recorded pair with the same model on both sides (Claude Haiku 5.5). The docs pair was repeated twice more with the same scores. In all three, the agents' machines could not open the Build Break site, so only the agent with the docs tool could look up the rules: read it as access against no access. The memory test uses made-up notes that we wrote, not a real earlier session, and the checkout in the browser test is a simulation. These are single observations, not statistics. Runs where the tool failed or did not help stay published.

## What you can do

- **Guess.** Three recorded tests. The grades stay sealed until you pick, and your guess joins a live count of everyone else's.
- **Try your own.** Choose a model, a job and a tool in one sentence, and watch two agents work live. Under "More settings" are all twelve tools, limits, your own job or a public GitHub commit, and your own OpenAI or Gemini key. Your key is used for that request only.
- **Auto-tune.** The agent tries one tool at a time, keeps those that help, and then sits a final test on a job it has never seen. In [the published search](https://harness-lab-plum.vercel.app/?evolution=k1709zpkq1qbw7mt5wbm0qbpk18mqs61) the winner did worse on that last test, which is why it exists.
- **Take the agent with you.** Download agent B as a script you can run.

## How it works

1. Convex stores the two setups and the job, and reserves a slot for the pair.
2. Mastra starts both agents. Each gets its own fresh Daytona machine with the same files.
3. The agents run on [Pi](https://github.com/earendil-works/pi) with four basic tools: read, write, edit and bash. The extra tool is the only difference.
4. Every step is written to Convex, and every open page updates as it happens.
5. The finished code goes to a separate machine with no credentials, where a fixed set of checks decides the score. The agent's own opinion never counts.

| Partner | What it does here | Code |
| --- | --- | --- |
| Convex | Runs, live steps, guesses and totals, run slots and time limits, scheduled auto-tune | [`convex/`](convex) |
| Daytona | One machine per agent, another one for grading | [`daytona.ts`](src/lib/partners/daytona.ts) |
| Mastra | Runs the two agents as a pair | [`mastra.ts`](src/lib/partners/mastra.ts) |
| Firecrawl | The live docs tool | [`firecrawl.ts`](src/lib/partners/firecrawl.ts) |
| Anchor Browser | The web browser tool | [`anchorbrowser.ts`](src/lib/partners/anchorbrowser.ts) |
| Supermemory | The project memory tool | [`supermemory.ts`](src/lib/partners/supermemory.ts) |

Sentry and Instabox adapters are in the code but are switched off in production, so we don't count them.

### Reading the picture

Each run is drawn as air flowing past whatever the agent did. One line is one check. A bump is a step, as wide as the time it took, and orange bumps are calls to the extra tool. After a failed step the flow shakes. At the end, lines that break up are checks the code failed. The drawing comes straight from the recorded steps ([`src/lib/trace`](src/lib/trace)).

![The project memory test after the guess: 3 of 6 checks without memory, 6 of 6 with it](public/demo/single-module-proof.png)

## Run it yourself

```bash
npm ci
npm run typecheck
npm test
npm run build
```

For a local copy, link a **development** Convex deployment, copy the names in `.env.example` to `.env.local`, and add a worker token, a Daytona key and one model key. Then run `npm run dev`. The browser grading tests need Chromium: set `HARNESS_LAB_CHROMIUM_PATH` to yours, and `HARNESS_LAB_REQUIRE_BROWSER=1` to make them compulsory.

The app and the Convex functions ship together. Read the [deployment checklist](docs/DEPLOYMENT_CHECKLIST.md) first.

## Limits

- The check code is public, and an agent determined to cheat could try to. Treat scores as a demo, not a leaderboard.
- Costs are model estimates. Machine and partner charges are not included.
- Your own jobs are only graded if you give a command to check them.

More: [experiment design](docs/EXPERIMENT_DESIGN.md) · [jobs and their origins](docs/benchmark-pack.md) · [auto-tune](docs/EVOLUTION_LAB.md) · [interface notes](DESIGN.md)
