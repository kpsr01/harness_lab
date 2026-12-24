# Recoverable processing queue

A local event-export worker queue. Incident: crashed workers leave jobs permanently in progress, and stale workers can acknowledge jobs since reclaimed. Fix queue behavior. This is an original synthetic held-out fixture: not an external project or production queue.

`createQueue({ now, leaseMs = 1000, maxAttempts = 3 })` receives a fake clock callback (milliseconds). Its synchronous API:
- enqueue(id, payload) creates a queued job; returns false for duplicate ID without rewriting state, true otherwise.
- claim(worker) picks the first available job in insertion order, including expired running leases. At each claim increment attempts, assign a fresh opaque lease token (different on each claim), and return {id,payload,token,attempts,expiresAt}, or null if none. Exactly at expiresAt a lease is expired. Once maxAttempts are consumed, the expired running job becomes dead (not claimable). Later jobs remain eligible.
- complete(id, token) succeeds only for an existing currently running job, exact current token, and nonexpired lease. On success mark completed; otherwise return false, leaving state unchanged.
- fail(id, token) has the same validity rule; on success requeue unless maxAttempts reached, when it marks dead.
- get(id) returns null for missing ID or a detached snapshot with job status, attempts, payload, token, expiresAt. External mutations of enqueue payload, claim payload, or get result must not modify queue state; snapshots preserve JSON-compatible payloads.
- Claiming or reading an unknown ID must never authorize a job. Completed/dead jobs aren't retried.

No wall-clock delays, packages, external API, or real worker required. npm test exercises smoke behavior only.
