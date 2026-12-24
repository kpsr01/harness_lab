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

await runCheck("truncate-future-on-push", "pushState after undo clears redo branch", "regression", async () => {
  let h = mod.createHistory({ step: 0 });
  h = mod.pushState(h, { step: 1 });
  h = mod.undo(h);
  h = mod.pushState(h, { step: 99 });
  if (h.future.length !== 0 || h.present.step !== 99) {
    throw new Error(`Expected empty future after new push, got ${JSON.stringify(h)}`);
  }
});

await runCheck("boundary-noop", "undo on empty past and redo on empty future are safe no-ops", "regression", async () => {
  const h = mod.createHistory({ step: 0 });
  if (mod.undo(h).present.step !== 0 || mod.redo(h).present.step !== 0) {
    throw new Error("Boundary undo/redo altered present state");
  }
});

await runCheck("shortcut-mapping", "resolveBoardShortcut maps Cmd/Ctrl+Z to undo and Cmd/Ctrl+Shift+Z or Ctrl+Y to redo", "ui", async () => {
  const undoCmd = mod.resolveBoardShortcut({ key: "z", metaKey: true, ctrlKey: false, shiftKey: false });
  const redoCmd = mod.resolveBoardShortcut({ key: "z", metaKey: true, ctrlKey: false, shiftKey: true });
  const redoCtrlY = mod.resolveBoardShortcut({ key: "y", metaKey: false, ctrlKey: true, shiftKey: false });
  if (undoCmd !== "undo" || redoCmd !== "redo" || redoCtrlY !== "redo") {
    throw new Error(`Unexpected shortcuts: ${JSON.stringify({ undoCmd, redoCmd, redoCtrlY })}`);
  }
});

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
const result = {
  passed: passedChecks === totalChecks,
  score: Number((passedChecks / totalChecks).toFixed(2)),
  totalChecks,
  passedChecks,
  evaluatorVersion: "kanban-memory-grader@1.0.0",
  summary: `${passedChecks}/${totalChecks} independent Memory Follow-up checks passed.`,
  checks,
};

console.log(JSON.stringify(result));
