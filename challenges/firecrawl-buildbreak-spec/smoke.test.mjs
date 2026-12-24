import assert from "node:assert/strict";
import {
  getEventRules,
  getParticipantCreditPartners,
  getPartnerDocsUrl,
  validateSubmission,
} from "./spec-validator.mjs";

assert.equal(typeof getEventRules, "function");
assert.equal(typeof getParticipantCreditPartners, "function");
assert.equal(typeof getPartnerDocsUrl, "function");
assert.equal(typeof validateSubmission, "function");
console.log("Smoke check passed (exports exist).");
