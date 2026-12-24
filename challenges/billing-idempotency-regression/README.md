# Purchased credit service

A compact local simulation of a billing worker, not a production payment processor. The issue is inspired by [Open SaaS #688](https://github.com/wasp-lang/open-saas/issues/688) in the MIT-licensed Open SaaS repository. This implementation and fixtures are independently authored for Harness Lab; no upstream code or data is copied.

The ingress has already verified the provider's signature. `handleWebhook` consumes event objects with `id`, `type`, `accountId`, and `credits`. Unsupported types are acknowledged without side effects. For `invoice.paid`, event ID and account ID are non-empty strings, and credits must be a positive safe integer. Affected customers must exist. Invalid events reject without changing any data.

Observed incident: retrying the same event grants extra credits. Two deliveries can also interleave. Each delivery of an already-committed event must return { status: "duplicate" }; a first application returns { status: "applied" }. An unsupported event returns { status: "ignored" }. The database transaction API provides serialized atomic updates and rolls back on exceptions. Use it correctly; no global, process-specific dedupe state. The credit grant and processed event marker must commit together. A failed grant must not consume the event ID. Different events must still increase credits independently, even when concurrently delivered.

The supplied tests are a smoke suite. Run `npm test`; add focused regression tests as needed. No database credentials, provider network, or packages are required.
