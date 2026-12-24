export function isCreditEvent(event) { return event?.type === "invoice.paid"; }
export function validateCreditEvent(event) {
  if (typeof event.id !== "string" || !event.id.trim()) throw Error("Invalid event ID");
  if (typeof event.accountId !== "string" || !event.accountId.trim()) throw Error("Invalid account");
  if (!Number.isSafeInteger(event.credits) || event.credits <= 0) throw Error("Invalid credits");
}
