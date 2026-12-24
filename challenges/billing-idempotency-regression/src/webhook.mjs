import { isCreditEvent, validateCreditEvent } from "./events.mjs";
export async function handleWebhook(store, event) {
  if (!isCreditEvent(event)) return { status: "ignored" };
  validateCreditEvent(event);
  await store.transaction(async tx => {
    await tx.grantCredits(event.accountId, event.credits);
  });
  return { status: "applied" };
}
