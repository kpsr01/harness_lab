import test from "node:test";
import assert from "node:assert/strict";
import { createStore } from "../src/store.mjs";
import { handleWebhook } from "../src/webhook.mjs";
test("one invoice grants credits", async () => {
  const store = createStore({ a: 5 });
  assert.deepEqual(await handleWebhook(store,{id:"invoice1",type:"invoice.paid",accountId:"a",credits:10}),{status:"applied"});
  assert.equal(store.balance("a"),15);
});
test("unsupported events ignored", async () => {
  assert.deepEqual(await handleWebhook(createStore(),{type:"checkout.started"}),{status:"ignored"});
});
