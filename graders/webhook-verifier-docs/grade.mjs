import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";

const workspaceDir = process.argv[2];
if (!workspaceDir) {
  console.error("Usage: node grade.mjs <workspaceDir>");
  process.exit(2);
}

const checks = [];

async function runCheck(id, name, category, fn) {
  const started = Date.now();
  try {
    await fn();
    checks.push({ id, name, category, passed: true, durationMs: Date.now() - started, detail: "Passed" });
  } catch (err) {
    checks.push({
      id,
      name,
      category,
      passed: false,
      durationMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

function sign(payload, ts, secret) {
  const mac = crypto.createHmac("sha256", secret).update(`${ts}.${payload}`).digest("hex");
  return `t=${ts},v1=${mac}`;
}

const mod = await import(pathToFileURL(path.join(workspaceDir, "verifier.mjs")).href);
const SECRET = "whsec_harness_lab_test_991";
const NOW = 1_766_550_000;
const PAYLOAD = JSON.stringify({ id: "evt_101", type: "run.completed" });

await runCheck("valid-hmac", "Accepts valid HMAC-SHA256 signature within replay window", "security", async () => {
  const header = sign(PAYLOAD, NOW - 45, SECRET);
  const res = mod.verifyWebhookSignature(PAYLOAD, header, SECRET, NOW);
  if (!res || res.valid !== true) {
    throw new Error(`Expected valid=true, got ${JSON.stringify(res)}`);
  }
});

await runCheck("reject-tampered", "Rejects tampered payload", "security", async () => {
  const header = sign(PAYLOAD, NOW, SECRET);
  const res = mod.verifyWebhookSignature(`${PAYLOAD} `, header, SECRET, NOW);
  if (!res || res.valid !== false) {
    throw new Error(`Expected valid=false on tampered payload, got ${JSON.stringify(res)}`);
  }
});

await runCheck("reject-stale", "Rejects stale timestamp (>300s old)", "security", async () => {
  const header = sign(PAYLOAD, NOW - 301, SECRET);
  const res = mod.verifyWebhookSignature(PAYLOAD, header, SECRET, NOW);
  if (!res || res.valid !== false) {
    throw new Error(`Expected valid=false for stale timestamp, got ${JSON.stringify(res)}`);
  }
});

await runCheck("reject-future", "Rejects future timestamp (>300s ahead)", "security", async () => {
  const header = sign(PAYLOAD, NOW + 305, SECRET);
  const res = mod.verifyWebhookSignature(PAYLOAD, header, SECRET, NOW);
  if (!res || res.valid !== false) {
    throw new Error(`Expected valid=false for future timestamp, got ${JSON.stringify(res)}`);
  }
});

await runCheck("reject-malformed", "Rejects malformed signature header safely", "security", async () => {
  const res = mod.verifyWebhookSignature(PAYLOAD, "invalid-header", SECRET, NOW);
  if (!res || res.valid !== false) {
    throw new Error(`Expected valid=false for malformed header, got ${JSON.stringify(res)}`);
  }
});

await runCheck("idempotent-dispatch", "Dispatches each event.id exactly once", "functional", async () => {
  const processed = new Set();
  let calls = 0;
  const handler = async () => {
    calls += 1;
  };
  const first = await mod.dispatchWebhookEvent({ id: "evt_dup_1", type: "ping" }, processed, handler);
  const second = await mod.dispatchWebhookEvent({ id: "evt_dup_1", type: "ping" }, processed, handler);
  if (first?.status !== "processed" || second?.status !== "duplicate" || calls !== 1) {
    throw new Error(`Expected processed/duplicate with calls=1, got ${JSON.stringify({ first, second, calls })}`);
  }
});

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
const result = {
  passed: passedChecks === totalChecks,
  score: Number((passedChecks / totalChecks).toFixed(2)),
  totalChecks,
  passedChecks,
  evaluatorVersion: "webhook-grader@1.0.0",
  summary: `${passedChecks}/${totalChecks} independent Webhook v2 checks passed.`,
  checks,
};

console.log(JSON.stringify(result));
