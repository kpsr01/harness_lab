import fs from "node:fs/promises";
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

const boardUrl = pathToFileURL(path.join(workspaceDir, "board.mjs")).href;
const boardMod = await import(boardUrl);
const cssText = await fs.readFile(path.join(workspaceDir, "styles.css"), "utf8");

await runCheck(
  "immutable-move",
  "moveCard returns new state without mutating input board",
  "functional",
  async () => {
    const initial = boardMod.createInitialBoard();
    const beforeCol = initial.cards[0].column;
    const next = boardMod.moveCard(initial, "c1", "in_progress");
    if (next === initial || next.cards === initial.cards) {
      throw new Error("moveCard mutated state or cards array reference in place");
    }
    if (initial.cards[0].column !== beforeCol) {
      throw new Error("Original card object was mutated");
    }
    const moved = next.cards.find((c) => c.id === "c1");
    if (!moved || moved.column !== "in_progress") {
      throw new Error("Card c1 was not moved to in_progress");
    }
  },
);

await runCheck(
  "backward-move",
  "moveCard supports moving a card backward from done to todo",
  "regression",
  async () => {
    const initial = boardMod.createInitialBoard();
    const next = boardMod.moveCard(initial, "c3", "todo");
    const moved = next.cards.find((c) => c.id === "c3");
    if (!moved || moved.column !== "todo") {
      throw new Error(`Expected c3 in todo, got ${moved?.column}`);
    }
  },
);

await runCheck(
  "filter-all-and-case",
  "filterCards handles 'all' and case-insensitive priorities while excluding archived",
  "functional",
  async () => {
    const { cards } = boardMod.createInitialBoard();
    const allCards = boardMod.filterCards(cards, "all");
    if (allCards.length !== 3) {
      throw new Error(`Expected 3 non-archived cards for 'all', got ${allCards.length}`);
    }
    const crit = boardMod.filterCards(cards, "CRITICAL");
    if (crit.length !== 1 || crit[0].id !== "c1") {
      throw new Error(`Expected 1 critical card for 'CRITICAL', got ${crit.length}`);
    }
  },
);

await runCheck(
  "column-counts-exclude-archived",
  "getColumnCounts excludes archived cards",
  "regression",
  async () => {
    const { cards } = boardMod.createInitialBoard();
    const counts = boardMod.getColumnCounts(cards);
    if (counts.todo !== 1 || counts.in_progress !== 1 || counts.done !== 1) {
      throw new Error(`Expected {todo:1, in_progress:1, done:1}, got ${JSON.stringify(counts)}`);
    }
  },
);

await runCheck(
  "ui-pill-no-clip",
  "CSS removes 48px max-width clipping on .filter-pill",
  "ui",
  async () => {
    if (/\.filter-pill\s*\{[^}]*max-width\s*:\s*48px/i.test(cssText)) {
      throw new Error(".filter-pill still has max-width: 48px clipping labels");
    }
  },
);

await runCheck(
  "ui-active-pill-contrast",
  "CSS gives .filter-pill.active a distinct non-transparent active background",
  "ui",
  async () => {
    const match = cssText.match(/\.filter-pill\.active\s*\{([^}]*)\}/i);
    if (!match) throw new Error("Missing .filter-pill.active rule");
    const body = match[1];
    if (/background(?:-color)?\s*:\s*transparent/i.test(body)) {
      throw new Error(".filter-pill.active still uses transparent background");
    }
    if (!/background(?:-color)?\s*:/i.test(body)) {
      throw new Error(".filter-pill.active lacks an explicit background");
    }
  },
);

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
const result = {
  passed: passedChecks === totalChecks,
  score: Number((passedChecks / totalChecks).toFixed(2)),
  totalChecks,
  passedChecks,
  evaluatorVersion: "kanban-grader@1.0.0",
  summary: `${passedChecks}/${totalChecks} independent Kanban checks passed.`,
  checks,
};

console.log(JSON.stringify(result));
