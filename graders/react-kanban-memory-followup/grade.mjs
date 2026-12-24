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

const mod = await import(pathToFileURL(path.join(workspaceDir, "history.mjs")).href);

await runCheck("push-immutable", "pushState appends previous present to past and clears future immutably", "functional", async () => {
  const h0 = mod.createHistory({ step: 0 });
  const h1 = mod.pushState(h0, { step: 1 });
  if (h0.past.length !== 0 || h1.past.length !== 1 || h1.present.step !== 1 || h1.future.length !== 0) {
    throw new Error(`Unexpected history after push: ${JSON.stringify({ h0, h1 })}`);
  }
});

await runCheck("undo-redo-roundtrip", "undo and redo restore states cleanly", "functional", async () => {
  let h = mod.createHistory({ step: 0 });
  h = mod.pushState(h, { step: 1 });
  h = mod.pushState(h, { step: 2 });
  const u1 = mod.undo(h);
  if (u1.present.step !== 1 || u1.future.length !== 1) {
    throw new Error(`Unexpected undo state: ${JSON.stringify(u1)}`);
  }
  const r1 = mod.redo(u1);
  if (r1.present.step !== 2 || r1.future.length !== 0) {
    throw new Error(`Unexpected redo state: ${JSON.stringify(r1)}`);
  }
});

await runCheck("boundary-and-truncate", "pushState after undo clears future; empty undo/redo are safe no-ops", "regression", async () => {
  let h = mod.createHistory({ step: 0 });
  if (mod.undo(h).present.step !== 0 || mod.redo(h).present.step !== 0) {
    throw new Error("Boundary undo/redo altered present");
  }
  h = mod.pushState(h, { step: 1 });
  h = mod.undo(h);
  h = mod.pushState(h, { step: 99 });
  if (h.future.length !== 0 || h.present.step !== 99) {
    throw new Error(`Expected empty future after push, got ${JSON.stringify(h)}`);
  }
});

await runCheck("memory-depth-cap-50", "[Session 1 Memory ADR] Caps past history depth at MAX_HISTORY_DEPTH = 50", "regression", async () => {
  let h = mod.createHistory({ step: 0 });
  for (let i = 1; i <= 65; i++) {
    h = mod.pushState(h, { step: i });
  }
  if (h.past.length !== 50) {
    throw new Error(`Expected past.length capped at 50 per Session 1 ADR, got ${h.past.length}`);
  }
});

await runCheck("memory-revision-counter", "[Session 1 Memory ADR] Tracks monotonic revision starting at 1, incremented on pushState", "functional", async () => {
  const h0 = mod.createHistory({ step: 0 });
  const h1 = mod.pushState(h0, { step: 1 });
  const h2 = mod.pushState(h1, { step: 2 });
  const u1 = mod.undo(h2);
  if (h0.revision !== 1 || h1.revision !== 2 || h2.revision !== 3 || u1.revision !== 3) {
    throw new Error(`Expected revision 1 -> 2 -> 3 (preserved on undo), got ${JSON.stringify({ r0: h0.revision, r1: h1.revision, r2: h2.revision, ru: u1.revision })}`);
  }
});

await runCheck("memory-shortcuts-with-escape", "[Session 1 Memory ADR] Maps Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y, and Escape -> clear_filter", "ui", async () => {
  const undoCmd = mod.resolveBoardShortcut({ key: "z", metaKey: true, ctrlKey: false, shiftKey: false });
  const redoCmd = mod.resolveBoardShortcut({ key: "z", metaKey: true, ctrlKey: false, shiftKey: true });
  const redoCtrlY = mod.resolveBoardShortcut({ key: "y", metaKey: false, ctrlKey: true, shiftKey: false });
  const clearEsc = mod.resolveBoardShortcut({ key: "Escape", metaKey: false, ctrlKey: false, shiftKey: false });
  if (undoCmd !== "undo" || redoCmd !== "redo" || redoCtrlY !== "redo" || clearEsc !== "clear_filter") {
    throw new Error(`Unexpected shortcuts: ${JSON.stringify({ undoCmd, redoCmd, redoCtrlY, clearEsc })}`);
  }
});

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
console.log(
  JSON.stringify({
    passed: passedChecks === totalChecks,
    score: Number((passedChecks / totalChecks).toFixed(2)),
    totalChecks,
    passedChecks,
    evaluatorVersion: "kanban-memory-grader@2.0.0",
    summary: `${passedChecks}/${totalChecks} independent Memory ADR checks passed.`,
    checks,
  }),
);
