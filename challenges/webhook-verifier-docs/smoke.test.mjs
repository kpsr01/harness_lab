import assert from "node:assert/strict";
import { verifyWebhookSignature, dispatchWebhookEvent } from "./verifier.mjs";

assert.equal(typeof verifyWebhookSignature, "function");
assert.equal(typeof dispatchWebhookEvent, "function");
console.log("Smoke check passed (exports exist).");
