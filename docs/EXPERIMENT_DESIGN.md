# Harness Lab: the wind tunnel for coding agents

The product is an interactive experiment environment, not a new foundation model or another coding chatbot. Freeze the model, task, starting files, grader and resource policy; change a harness mechanism; inspect the evidence; promote a candidate only after observing the outcome. A successful run is an observation, not a proof that a module is universally better.

## External research and design decisions

- [Harness-Bench](https://arxiv.org/abs/2605.27922) evaluates harness configuration effects across model backends under common task and grading protocols. Harness Lab makes comparable experiments accessible through a live visual workspace.
- [LangChain: improving Deep Agents with harness engineering](https://www.langchain.com/blog/improving-deep-agents-with-harness-engineering) shows that traces help diagnose and improve prompts, tools and middleware. This motivates evidence-linked suggestions rather than opaque scores.
- [Agentic Harness Engineering](https://arxiv.org/abs/2604.25850) emphasizes explicit component versions, execution evidence and predictions verified by subsequent outcomes. Keep a change hypothesis alongside each candidate and treat its result as evidence.
- [HarnessFlow](https://arxiv.org/abs/2611.06254) and [HarnessOpt-Bench](https://arxiv.org/abs/2608.06301) study optimization under bounded candidate-evaluation budgets. The lab should keep validation and optimization distinct, and never auto-spend to search.
- [Harnesslab (Go)](https://github.com/ittakestwo123/Harnesslab) already combines configurable runtimes with a command-line experiment/replay/optimizer workflow. Our differentiator is a browser-native visual development laboratory: editable modular harnesses, Convex-powered side-by-side evidence, and direct inspection of the code and UI produced in isolated environments. This is not a claim that harness benchmarking or automatic optimization originated here.
- [Coding-agent harness benchmark](https://github.com/NaC-L/harness-bench) and [TraceTrial-Bench](https://github.com/TraceLite-AI/TraceTrial-Bench) distinguish correct final artifacts from harness reliability. Missing data stays missing; failed trials remain visible.

## Demonstration

1. Start in the arena with the same provider and model on both lanes.
2. Select a public seeded challenge; show its snapshot, grader version and the only changed component.
3. Watch the evidence: shell/tool calls, actual retrieved documentation, runtime states, file changes and independent verification.
4. Compare correctness first; compare time and model cost next. Inspect differences and linked events before choosing the next hypothesis.
5. Promote or revise a configuration and run a new controlled experiment. Repeated paired trials expose run-to-run variation. Never imply causality from a bundled multi-variable change.
6. When live sandbox/provider access is unavailable, only display original recorded evidence and identify it as a historical run. Do not substitute a hand-scripted outcome.

Current recorded deployment evidence from 2026-12-24 at the original V1 commit:
- Live Kanban pair: 6/6 vs 6/6, 51.6s vs 42.7s.
- Live Build Break spec pair: 0/6 vs 6/6, 19.7s vs 34.7s, with Firecrawl retrieval events. Several modules changed, so this does not establish the individual Firecrawl effect.
- A later live Kanban pair tied 6/6 and the simpler challenger was slower; Anchor Browser attempts returned errors.
- Replays are not extra observations. These earlier results used the original grader versions; do not combine them with changed evaluators or snapshots.

## Caveats

The seeded tasks and their graders live in a public repository. A fresh independently operated grader does not mean the answer checks are secret from an adversarial agent with public internet access. Never evaluate arbitrary generated scripts in a credential-bearing application process. Reserve operator-only custom repository experiments for repositories the operator is authorized to use. A custom verification command can be modified indirectly by an agent if it trusts files in that workspace, and therefore carries a weaker verification guarantee than a separately controlled evaluator.

Model estimates omit partner infrastructure/API charges unless measured and reported separately. A single race is not a statistically reliable ranking; no result guarantees success on another repository or model.

## Interface research

The arena uses a distinct research-instrument visual language (warm paper, dark comparison area, cobalt and vermilion lanes) instead of a generic dashboard. It keeps the primary race and result visible, progressively discloses the advanced settings and raw evidence, and uses restrained state transitions rather than decorative motion. Applied references:

- [Anthropic frontend-design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md): establish a specific visual direction, meaningful typography, composition and purposeful details.
- [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines): focus states, accessibility, responsive behavior, explicit loading/error states.
- [Emil Kowalski's animation guidance](https://emilkowal.ski/ui/7-practical-animation-tips): deliberate interaction feedback and animation that helps communicate state.
