import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildKanbanPreviewSrcDoc } from "./preview.mjs";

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
const boardText = await fs.readFile(path.join(workspaceDir, "board.mjs"), "utf8");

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

// Use the exact trusted preview renderer and measured element geometry in
// Chromium. Network requests are aborted; the preview runs in an ephemeral
// browser context, not against a live authenticated app.
let browser;
let page;
let browserFailure;
try {
  const { chromium } = await import("playwright");
  browser = await chromium.launch({
    headless: true,
    ...(process.env.HARNESS_LAB_CHROMIUM_PATH ? { executablePath: process.env.HARNESS_LAB_CHROMIUM_PATH } : {}),
  });
  page = await browser.newPage({ viewport: {width: 900, height: 600 } });
  await page.route("**/*", route => route.abort());
  await page.setContent(buildKanbanPreviewSrcDoc(boardText, cssText), { waitUntil: "domcontentloaded", timeout: 10_000 });
  await page.locator(".filter-pill").first().waitFor({ timeout: 3000 });
} catch (error) {
  const text = error instanceof Error ? error.message : String(error);
  browserFailure = text.slice(0, 500);
}
function requirePage() {
  if (!page || browserFailure) throw new Error("Chromium preview unavailable: " + (browserFailure ?? "unknown error"));
  return page;
}
try {
  await runCheck("ui-pill-no-clip", "Chromium: filter labels fully visible", "ui", async () => {
    const actual = requirePage();
    const pills = await actual.locator(".filter-pill").evaluateAll(elements =>
      elements.map(el => ({
        text: el.textContent,
        width: el.clientWidth,
        fullWidth: el.scrollWidth,
        height: el.clientHeight,
        fullHeight: el.scrollHeight,
      })),
    );
    if (pills.length !== 5 || !pills.some(p => p.text === "Critical")) throw new Error("Missing expected filter controls");
    const clipped = pills.filter(p => p.width <= 0 || p.height <= 0 || p.fullWidth > p.width + 1 || p.fullHeight > p.height + 1);
    if (clipped.length) throw new Error("Clipped filter labels: " + clipped.map(p=>p.text).join(", "));
  });
  await runCheck("ui-active-pill-contrast", "Chromium: selected filter visibly distinct and interactive", "ui", async () => {
    const actual = requirePage();
    await actual.locator('[data-filter="critical"]').click({ timeout: 3000 });
    const observation = await actual.evaluate(() => {
      const selected = document.querySelector('[data-filter="critical"]');
      const inactive = document.querySelector('[data-filter="all"]');
      if (!selected || !inactive) return null;
      const a = getComputedStyle(selected);
      const b = getComputedStyle(inactive);
      return {
        active: selected.classList.contains("active"),
        inactive: !inactive.classList.contains("active"),
        activeColor: a.backgroundColor,
        inactiveColor: b.backgroundColor,
        activeText: a.color,
        cardTitles: [...document.querySelectorAll(".card-title")].map(el=>el.textContent),
      };
    });
    if (!observation?.active || !observation.inactive || observation.activeColor === observation.inactiveColor ||
        /rgba\([^)]*,\s*0\)$|transparent/i.test(observation.activeColor)) {
      throw new Error("Computed active filter background not distinct and opaque");
    }
    function rgb(str) {
      const numbers = str.match(/[\d.]+/g)?.map(Number);
      return numbers && numbers.length >= 3 ? numbers.slice(0,3) : null;
    }
    function luminance(colors) {
      const channels = colors.map(c => {const unit=c/255; return unit<=0.04045?unit/12.92:((unit+0.055)/1.055)**2.4;});
      return 0.2126*channels[0]+0.7152*channels[1]+0.0722*channels[2];
    }
    const fg = rgb(observation.activeText), bg = rgb(observation.activeColor);
    if (!fg || !bg) throw new Error("Active filter foreground/background colors not measurable");
    const contrast = (Math.max(luminance(fg), luminance(bg))+0.05) / (Math.min(luminance(fg), luminance(bg))+0.05);
    if (contrast < 4.5) throw new Error("Active filter text contrast below 4.5:1");
    if (observation.cardTitles.length !== 1 || observation.cardTitles[0] !== "Fix auth redirect") {
      throw new Error("Clicking Critical did not filter the board");
    }
    await actual.locator('[data-filter="all"]').click({timeout: 3000});
    await actual.locator('[data-move="c3:todo"]').click({timeout: 3000});
    const moved = await actual.locator(".col").first().locator(".card-title").allTextContents();
    if (!moved.includes("Audit bundle size")) throw new Error("Done → Todo interaction failed in rendered board");
  });
} finally {
  await browser?.close();
}

const passedChecks = checks.filter((c) => c.passed).length;
const totalChecks = checks.length;
const result = {
  passed: passedChecks === totalChecks,
  score: Number((passedChecks / totalChecks).toFixed(2)),
  totalChecks,
  passedChecks,
  evaluatorVersion: "kanban-grader@2.0.0",
  summary: `${passedChecks}/${totalChecks} independent Kanban checks passed (4 functional/regression, 2 Chromium browser).`,
  checks,
};

console.log(JSON.stringify(result));
