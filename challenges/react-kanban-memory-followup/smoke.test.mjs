import assert from "node:assert/strict";
import { createHistory, pushState, undo, redo, resolveBoardShortcut } from "./history.mjs";

assert.equal(typeof createHistory, "function");
assert.equal(typeof pushState, "function");
assert.equal(typeof undo, "function");
assert.equal(typeof redo, "function");
assert.equal(typeof resolveBoardShortcut, "function");
console.log("Smoke check passed.");
