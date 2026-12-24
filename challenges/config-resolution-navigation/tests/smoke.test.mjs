import test from "node:test";
import assert from "node:assert/strict";
import { showConfig } from "../packages/cli/src/show-config.mjs";
import { createPlan } from "../packages/runner/src/plan.mjs";
test("flat default config",() => assert.deepEqual(showConfig({defaults:{x:1}}),{x:1}));
test("standalone profile overrides a value",() => assert.equal(createPlan({defaults:{runtime:{port:3}},profiles:{test:{settings:{runtime:{port:4}}}}},"test").port,4));
