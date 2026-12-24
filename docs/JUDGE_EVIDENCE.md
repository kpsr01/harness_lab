# Judge-facing production evidence

[Live app](https://harness-lab-plum.vercel.app/) · [Published run history](https://harness-lab-plum.vercel.app/) · [Live partner evidence](https://harness-lab-plum.vercel.app/api/readiness/evidence)

**The question:** What changes when only the harness changes? Start with Pi's four tools, keep the coding model, starting workspace and evaluator frozen, and test a single capability. Each score comes from independent checks rather than the agent claiming it completed a task.

Initial results below came from the publicly deployed app on `c5aa13e`, using Claude Haiku 5.5, temperature 0, thinking off, and max output 4096. Model estimates exclude sandbox/partner charges; latency is observed elapsed time, not a universal benchmark. The small number of runs supports a demo, not a statistically significant generalization.

## 1. Memory: one module

[Inspect the live recorded comparison](https://harness-lab-plum.vercel.app/?experiment=j57dwrwbsy7vaw17p4sct0hbn18mpxnk)

| Lane | Checks | Time | Est. model cost |
| --- | ---: | ---: | ---: |
| Vanilla | 3/6 | 17.303s | $0.002615 |
| + Supermemory | 6/6 | 15.346s | $0.002788 |

The only changed variable was Supermemory. Warm mode used the explicitly labeled **synthetic prior-session archive** (three ADRs), not a real earlier agent run. Live adapter events record indexed and recalled ADRs, one search hit and a saved note. Baseline missed the history cap, monotonic revision and keyboard-shortcut conventions; challenger passed all three. Snapshot `5f3a07a9ca96a4477873391c57e5a67aee2edd484a63ba07dc263d4a76820439`, evaluator `kanban-memory-grader@2.0.0`.

## 2. Documentation: repeat the same A/B three times

Firecrawl is the sole module change. Each independent cold pair starts from the same frozen seed (snapshot `3b33dcd8d1d278ca18c362efc800d3cf8b31cb9abdd13d5f83c0bf6797fd612e`; `buildbreak-spec-grader@1.0.0`).

| Pair | Checks control → variant | Time control → variant | Est. model cost control → variant | Successful retrieval operations |
| --- | --- | --- | --- | ---: |
| [1](https://harness-lab-plum.vercel.app/?experiment=j572m50jf4c7hh4x5b577h7rfs8mqnk5) | 2/6 → 6/6 | 15.988s → 47.306s | $0.002725 → $0.010200 | 11 |
| [2](https://harness-lab-plum.vercel.app/?experiment=j574n0bwrq39w5a7y00g7zm4nx8mpv2m) | 2/6 → 6/6 | 19.757s → 42.537s | $0.002659 → $0.013364 | 13 |
| [3](https://harness-lab-plum.vercel.app/?experiment=j575af8rb9cd6ks044vjp6w7058mpfxa) | 2/6 → 6/6 | 17.117s → 42.979s | $0.002730 → $0.012896 | 14 |

**Aggregate:** vanilla 6/18 individual checks, 0/3 all-pass; Firecrawl 18/18, 3/3 all-pass. Median elapsed 17.117s → 42.979s (ranges 15.988–19.757s vs 42.537–47.306s); median estimated model cost $0.002725 → $0.012896. 38 successful real retrieval operations; no adapter error events. The added capability consistently improved correctness in these three comparable pairs at the cost of more time and model spend. No universal speed or cost improvement is claimed.

## 3. Evolution: a training win that did not transfer

[Open the actual published study](https://harness-lab-plum.vercel.app/?evolution=k1709zpkq1qbw7mt5wbm0qbpk18mqs61)

Preselected cost objective, two allowed training mutations (code search, verification loop), then a separate held-out worker queue task. The rule accepts a module only with non-regressing independent correctness and material improvement (at least 10% in the selected metric when correctness ties). The module proposal logic is deterministic and uses training observations only.

| Trial | Module | Checks control → variant | Time control → variant | Est. model cost control → variant | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| Training 1 | Code search | 10/10 → 10/10 | 26.101s → 22.556s | $0.004557 → $0.004346 | Rejected; 4.6% saving below threshold |
| Training 2 | Verification loop | 10/10 → 10/10 | 30.996s → 22.418s | $0.005584 → $0.004273 | Accepted; 23.5% lower observed cost |
| Holdout | Selected verification loop | 8/8 → 8/8 | 16.857s → 19.076s | $0.002838 → $0.003337 | Regressed; 17.6% higher observed cost |

**Result:** The training champion did not demonstrate generalization. The public summary contains all trials and the holdout regression (no private run links or raw prompts). Total estimated model cost across the six runs: $0.024935; $0.60 model estimate was reserved, not spent. Training snapshot `49a5d60aaca69125009218027aa64726f16a24ecc13e6c29c3ba0dc10ae68d6f` (`config-grader@1.0.0`); holdout snapshot `db44c360e0aa25f827b20dc1e7ac1c15821f608fd06d60ef580a6cb65708ccad` (`queue-grader@1.0.0`).

## 4. Anchor Browser: failed attempts and verified repair

[Recorded Anchor-only pair](https://harness-lab-plum.vercel.app/?experiment=j579kg8t7q3tp5nj9sfthtfa9d8mqpcb)

| Lane | Checks | Time | Est. model cost |
| --- | ---: | ---: | ---: |
| Vanilla | 6/6 | 11.812s | $0.002170 |
| + Anchor Browser | 6/6 | 14.521s | $0.002601 |

The challenger attempted the live inspection but the provider returned HTTP 401. It still passed the task through other tools. This is **failed provider verification**, not evidence Anchor Browser works. The failed operation remains public. After a credential update, [a second attempt](https://harness-lab-plum.vercel.app/?experiment=j57c04n6tzz439hd7yk6fyqhfn8mq417) returned 403. Both attempts remain negative evidence. Snapshot `94cbeafa76e3d876b2262d01329c48db3e28a6845569177d0bb248a10d4d28bf`, evaluator `kanban-grader@2.0.0`.

The adapter was changed to direct native CDP, using Anchor's ordinary cloud browser session API instead of hosted code execution. [Successful production retest on 30aac25](https://harness-lab-plum.vercel.app/?experiment=j57cmezs6939xpf5vmgxe7wrg58mppkt):

| Lane | Checks | Time | Est. model cost |
| --- | ---: | ---: | ---: |
| Vanilla | 6/6 | 10.930s | $0.002171 |
| + Anchor Browser | 6/6 | 26.424s | $0.004011 |

Three actual Anchor Chromium inspections returned HTTP 200 and DOM/CSS from the rendered Kanban. Equal independent correctness; the extra module increased latency and model spend in this single run. The live partner evidence endpoint confirmed Anchor observed (3 successful operations), bringing the verified partner count to six.

## 5. Browser mode: normal snapshot vs DOM code

[Production comparison on e46b71a](https://harness-lab-plum.vercel.app/?experiment=j57598h2s5n998kdzf460e6qxd8mq1jy). Both lanes used Anchor Browser with the same Claude Haiku 5.5, frozen Kanban workspace, viewport, budgets and independent evaluator. Only `inspectionMode` changed from 0 (fixed DOM/CSS snapshot) to 1 (model-written JavaScript confined to the isolated preview). Each made two successful remote browser calls.

| Mode | Checks | Time | Est. model cost | Input tokens | Model calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Normal snapshot | 6/6 | 19.052s | $0.002718 | 26,493 | 5 |
| DOM code mode | 6/6 | 17.865s | $0.002603 | 25,355 | 5 |

Observed elapsed time decreased 6.2%, model cost 4.2%, and input tokens 4.3%; equal independent correctness. This is a single paired observation. The code runs inside real Anchor Chromium with the preview CSP and subsequent network blocked, not the application's Node process or the paid hosted code execution API. This is DOM inspection code mode, not a general browser automation benchmark.

## 6. Partner evidence and reproduction

- Convex: public read query and persisted paired/live study observations.
- Daytona: completed, provisioned independent isolated workspaces and recorded grader results.
- Mastra: workflow-completed events from real paired executions.
- Firecrawl: real retrieval/tool results in the documentation studies.
- Supermemory: real indexing, recall, search and save events from the warm seeded fixture.
- Anchor Browser: direct CDP sessions successfully inspected the live rendered preview; earlier 401 and 403 failures remain public.
- Sentry, WorkOS, Instabox, Composio: optional code paths, unconfigured in production; no claim of successful live use.

Open [Harness Lab](https://harness-lab-plum.vercel.app/). The sponsor lab panel lets you load any of the three exact controlled setups or replay its actual record. The partner receipts below each scorecard show worker-observed operations and recovered checks, not just configured badges. You can also choose a seeded task, keep the model equal, enable just one module, select Daytona and the appropriate memory mode, then run the comparison. In Experiment options, isolate one module to repeat a three-pair study. Evolution selects candidates from the small approved list and tests the champion on a separate unseen task.

The initial five public A/B pairs and three Evolution pairs produced 16 lane runs ($0.079683 estimated model cost). Two additional Anchor retest pairs produced four more lane runs, one failed integration verification and one successful. Including the normal-vs-code pair, these 22 lane runs had observed estimated model cost of $0.098113 (not a final bill).

Run `npm run typecheck` and `npm test` for source validation. 104 contract and unit tests passed. The grader source is public; this is an honest controlled demonstration, not a tamper-proof benchmark.

## Interactive browser comparison (Dec 25 IST)

[Open the actual paired result](https://harness-lab-plum.vercel.app/?experiment=j575726e5krpst0r6v79y9h1n98mpg8s). The new frozen responsive incident dashboard has 10 independently exercised Chromium assertions; local starter 5/10, repaired reference 10/10. Both coding lanes used the same cold snapshot, Haiku model, browser viewport (390×844), Daytona and budgets. Only inspection mode changed.

| Observed metric | Snapshot | DOM code |
|---|---:|---:|
| Independent checks | 10/10 | 9/10 |
| Successful browser responses | 2 | 2 |
| Successful response characters | 18,731 | 1,586 |
| Browser errors | 3 | 4 |
| Elapsed coding | 32.528s | 37.355s |
| Model input tokens | 101,046 | 93,939 |
| Estimated model cost | $0.005572 | $0.005456 |

Code mode returned 91.5% fewer successful response characters while exercising multiple interaction states, but missed desktop two-column layout and was slower. Both modes hit provider rate limits (HTTP 429); code mode also had a page-inspection error. This is an honest tradeoff, not a claim of guaranteed efficiency or correctness. Browser character counts are not billed tokens; costs exclude partner services.

## One Anchor browser session, three checkout journeys

[Replay the completed vanilla vs Anchor comparison](https://harness-lab-plum.vercel.app/?experiment=j576q1v0k84ycmf0c2y7g6309d8mqqgx). The same model and starter wrote a reusable browser QA script and a measured JSON report. Independent Chromium verified all three report rows and the script at five sizes including two unseen ones.

| Metric | Vanilla | Anchor code mode |
|---|---:|---:|
| Independent checks | 9/9 | 9/9 |
| Coding time | 38.288s | 14.993s |
| Model calls | 8 | 6 |
| Tool calls | 9 | 7 |
| Input tokens | 39,643 | 28,550 |
| Estimated model cost | $0.003023 | $0.002041 |
| Remote Anchor operations | 0 | 1 |

Vanilla used its shell to install and run Playwright, while the challenger used one real Anchor Chromium session to execute the audit at 360, 768 and 1280px. The 633-character successful tool response records actual confirmation and geometry. The release matrix identifies the mobile page overflow and clipped receipt references on phone/tablet; at desktop the observed layout fit. No real payment or external checkout occurred. This is one post-fix paired observation: 60.8% less elapsed coding time and 32.5% less estimated model cost (partner infrastructure excluded), equal correctness. Earlier [snapshot-v-code checkout pair](https://harness-lab-plum.vercel.app/?experiment=j57158jqmjy6x6bsvmq0xqr1h98mqta1) had both 9/9 but the code lane fell back to local Chromium after a page error and rate limits. Preview publication was subsequently sequenced before browser inspection. All runs remain visible.
