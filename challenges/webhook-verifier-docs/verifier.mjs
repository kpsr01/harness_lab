/**
 * Webhook v2 Signature Verification & Idempotent Dispatcher
 *
 * Implement both exported functions according to the Webhook v2 specification:
 * 1. `verifyWebhookSignature(payload, signatureHeader, secret, nowSec)`
 *    - Header format: `t=<unix_seconds>,v1=<hex_hmac_sha256>`
 *    - Signed payload: `${t}.${payload}` using HMAC-SHA256 with `secret`
 *    - Replay protection: reject if |nowSec - t| > 300 seconds
 *    - Constant-time comparison using `crypto.timingSafeEqual`
 *    - Return `{ valid: boolean, reason?: string, timestamp?: number }`
 * 2. `dispatchWebhookEvent(event, processedIds, handler)`
 *    - If `processedIds.has(event.id)`, skip handler and return `{ status: "duplicate", eventId: event.id }`
 *    - Otherwise invoke `await handler(event)`, record `event.id` in `processedIds`,
 *      and return `{ status: "processed", eventId: event.id }`
 */

export function verifyWebhookSignature(_payload, _signatureHeader, _secret, _nowSec) {
  return { valid: false, reason: "not_implemented" };
}

export async function dispatchWebhookEvent(event, _processedIds, _handler) {
  return { status: "not_implemented", eventId: event?.id ?? "" };
}
