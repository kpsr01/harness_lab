# Visual coding benchmark pack

These fixtures were newly authored during Build Break. The task concepts are inspired by the public [AI Colosseum / Frontend Forge](https://github.com/kpsr01/openai-buildweek) project, which used frozen identical briefs, rendered previews and deterministic checks. Its earlier code, assets, generated outputs and result records are not reused.

| Task | Frozen input | Actual browser checks |
| --- | --- | --- |
| Frontend Forge: Signal 24 | Minimal page, fictional event facts and accessible registration contract | 10: semantics, facts, navigation, contrast, three viewport widths, valid and invalid registration, keyboard |
| Accessibility Repair: Cedar Clinic | Broken fictional appointment UI with local synthetic slots | 11: three viewport widths, correct slots, keyboard and visible state, reset, validation, receipt, modal dismissal/focus |

Each lane can build or repair a visually distinct page. Independent Chromium verification runs after coding in a fresh credential-free grading workspace; the candidate source is not imported by the credential-bearing worker. Browser requests are blocked. All registrations and appointments are simulations. UI design quality is inspectable in the rendered output, not a subjective score disguised as deterministic correctness.

The reference pages exist under `tests/fixtures/ui-forge` for offline regression testing and are not mounted in coding workspaces. To run both independent grader tests, provision local Chromium and set `HARNESS_LAB_CHROMIUM_PATH=/path/to/chromium` before `npm test -- --run tests/ui-forge.test.ts`. Without this path, fixture/version integrity tests still run.
