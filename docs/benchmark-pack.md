# Frozen benchmark pack v1

Harness Lab provides small, dependency-free **coding reproductions**, not SWE-bench or a claim of broad real-world performance. All starter code and independent grader code are authored for Harness Lab. Snapshot hashes are the catalog's length-delimited recursive SHA-256 digest of regular starter files; fixed digest assertions fail when a starter changes without a benchmark version change. Each grader evaluates the candidate in the separate evaluation sandbox. Test fixtures use fake local stores and clocks; no network or real provider interaction is necessary.

| Task | Intended use | Source / provenance | Starter SHA-256 | Grader |
| --- | --- | --- | --- | --- |
| Billing duplicate credit regression | Search/training | Independently authored compact reproduction inspired by the duplicate-credit bug reported in [wasp-lang/open-saas issue #688](https://github.com/wasp-lang/open-saas/issues/688), May 27 2026. Upstream [MIT license](https://github.com/wasp-lang/open-saas/blob/main/LICENSE); no upstream source copied. Not the upstream repository or a reproduction of its full architecture. | `96f404f42ccb86ff79374e567708b9d8f44d30f0674a8bb435cf86a99787ffe9` | billing-grader@1.0.0 |
| Config profile inheritance | Search/training, repo navigation | Original synthetic mini-monorepo with three consumers and a shared configuration package. Contracts and sample project fixtures are local; no external code or production data. | `49a5d60aaca69125009218027aa64726f16a24ecc13e6c29c3ba0dc10ae68d6f` | config-grader@1.0.0 |
| Recoverable worker queue | Reserved held-out transfer test | Original synthetic job-queue incident with deterministic fake clock. Different task, API, and failure mode from billing and Kanban. | `db44c360e0aa25f827b20dc1e7ac1c15821f608fd06d60ef580a6cb65708ccad` | queue-grader@1.0.0 |

Use queue recovery only after candidate harness selection for a transfer evaluation. It is publicly inspectable, not a statistically independent or private dataset. Do not tune against that held-out task then claim out-of-sample evidence. The repo-navigation fixture is a small multi-file project rather than a long-token-context stress test. Freeze model, budgets, starter digest, grader version, and run environment across compared harnesses.

Starter smoke suites intentionally pass; the independent evaluator exposes regressions. Expected starter scores: billing 4/8, config 1/10, queue 2/8. Public grader tests measure behavioral contract satisfaction; they are not adversarially hidden or guaranteed tamper-proof.

Local repeatability check:
```sh
npm test -- tests/benchmark-pack.test.ts
node graders/billing-idempotency-regression/grade.mjs "$PWD/challenges/billing-idempotency-regression"
node graders/config-resolution-navigation/grade.mjs "$PWD/challenges/config-resolution-navigation"
node graders/queue-recovery-holdout/grade.mjs "$PWD/challenges/queue-recovery-holdout"
```
