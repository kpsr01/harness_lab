import assert from "node:assert/strict";
import { createInitialBoard, COLUMNS } from "./board.mjs";

const board = createInitialBoard();
assert.equal(COLUMNS.length, 3);
assert.ok(board.cards.length >= 3);
console.log("Smoke check passed (run full verification to catch interaction & UI bugs).");
