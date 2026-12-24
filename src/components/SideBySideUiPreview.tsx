"use client";

import { useMemo } from "react";
import { CheckCircle2, Eye, XCircle } from "lucide-react";
import type { LiveRunDoc } from "@/components/RunLane";

interface UiSnapshotPayload {
  taskSlug?: string;
  updatedAt?: number;
  files?: Record<string, string>;
}

function parseSnapshot(json?: string): UiSnapshotPayload | null {
  if (!json) return null;
  try {
    return JSON.parse(json) as UiSnapshotPayload;
  } catch {
    return null;
  }
}

function buildKanbanPreviewSrcDoc(boardMjs: string, stylesCss: string): string {
  // Strip ESM `export ` keywords so the module runs cleanly inside an isolated inline script
  const runnableBoardJs = boardMjs
    .replace(/export\s+const\s+/g, "const ")
    .replace(/export\s+let\s+/g, "let ")
    .replace(/export\s+var\s+/g, "var ")
    .replace(/export\s+function\s+/g, "function ")
    .replace(/export\s+default\s+/g, "")
    .replace(/export\s*\{[^}]*\}\s*;?/g, "");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 12px;
    background: #070b12;
    color: #e2e8f0;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    font-size: 13px;
  }
  .board-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .board-title { font-weight: 700; font-size: 13.5px; color: #f8fafc; }
  .filter-bar { display: flex; gap: 6px; flex-wrap: wrap; }
  .columns-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .col { background: #0f172a; border: 1px solid #1e293b; border-radius: 8px; padding: 10px; min-height: 180px; }
  .col-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; font-weight: 700; }
  .col-count { background: #1e293b; color: #e2e8f0; padding: 1px 7px; border-radius: 999px; font-family: monospace; }
  .card { background: #111c33; border: 1px solid #263449; border-radius: 6px; padding: 8px; margin-bottom: 8px; }
  .card-title { font-weight: 600; font-size: 12px; color: #f1f5f9; }
  .card-meta { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; gap: 4px; }
  .prio { font-size: 10px; text-transform: uppercase; padding: 1px 6px; border-radius: 4px; background: #1e293b; color: #38bdf8; font-weight: 600; }
  .move-btn { background: #1e293b; color: #cbd5e1; border: 1px solid #334155; border-radius: 4px; padding: 2px 6px; font-size: 11px; cursor: pointer; }
  .move-btn:hover { background: #334155; color: #fff; }
  .err-box { background: rgba(244,63,94,0.12); border: 1px solid rgba(244,63,94,0.45); color: #fda4af; padding: 10px; border-radius: 6px; font-family: monospace; font-size: 11.5px; }
  /* Agent stylesheet under test */
  ${stylesCss}
</style>
</head>
<body>
  <div id="root"></div>
  <script>
    try {
      ${runnableBoardJs}

      let state = createInitialBoard();
      let activeFilter = "all";
      const PRIORITIES = ["all", "critical", "high", "medium", "low"];
      const LABELS = { todo: "Todo", in_progress: "In Progress", done: "Done" };

      function render() {
        const root = document.getElementById("root");
        const visibleCards = filterCards(state.cards, activeFilter);
        const counts = getColumnCounts(state.cards);

        const pillsHtml = PRIORITIES.map((p) => {
          const label = p === "all" ? "All" : p[0].toUpperCase() + p.slice(1);
          const activeClass = activeFilter === p ? "active" : "";
          return '<button type="button" class="filter-pill ' + activeClass + '" data-filter="' + p + '">' + label + '</button>';
        }).join("");

        const colsHtml = COLUMNS.map((col, colIdx) => {
          const colCards = visibleCards.filter((c) => c.column === col);
          const cardsHtml = colCards.map((c) => {
            const leftBtn = colIdx > 0
              ? '<button type="button" class="move-btn" data-move="' + c.id + ':' + COLUMNS[colIdx - 1] + '" title="Move left">←</button>'
              : '';
            const rightBtn = colIdx < COLUMNS.length - 1
              ? '<button type="button" class="move-btn" data-move="' + c.id + ':' + COLUMNS[colIdx + 1] + '" title="Move right">→</button>'
              : '';
            const backToTodoBtn = col === "done"
              ? '<button type="button" class="move-btn" data-move="' + c.id + ':todo" title="Move back to Todo">⟲ Todo</button>'
              : '';
            return '<div class="card">' +
              '<div class="card-title">' + c.title + '</div>' +
              '<div class="card-meta">' +
                '<span class="prio">' + c.priority + '</span>' +
                '<div style="display:flex;gap:4px;">' + leftBtn + rightBtn + backToTodoBtn + '</div>' +
              '</div>' +
            '</div>';
          }).join("");

          return '<div class="col">' +
            '<div class="col-head"><span>' + (LABELS[col] || col) + '</span><span class="col-count">' + (counts[col] ?? 0) + '</span></div>' +
            (cardsHtml || '<div style="color:#475569;font-size:11px;padding:6px 0;">No visible cards</div>') +
          '</div>';
        }).join("");

        root.innerHTML =
          '<div class="board-header">' +
            '<div class="board-title">Kanban Board Preview</div>' +
            '<div class="filter-bar">' + pillsHtml + '</div>' +
          '</div>' +
          '<div class="columns-grid">' + colsHtml + '</div>';

        root.querySelectorAll("[data-filter]").forEach((btn) => {
          btn.addEventListener("click", () => {
            activeFilter = btn.getAttribute("data-filter");
            render();
          });
        });

        root.querySelectorAll("[data-move]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const [cardId, targetCol] = btn.getAttribute("data-move").split(":");
            state = moveCard(state, cardId, targetCol);
            render();
          });
        });
      }

      render();
    } catch (err) {
      document.getElementById("root").innerHTML =
        '<div class="err-box">Preview runtime error: ' + String(err && err.message ? err.message : err) + '</div>';
    }
  </script>
</body>
</html>`;
}

function PreviewPane({
  role,
  run,
  taskSlug,
}: {
  role: "baseline" | "challenger";
  run: LiveRunDoc | null;
  taskSlug: string;
}) {
  const isChallenger = role === "challenger";
  const snap = useMemo(() => parseSnapshot(run?.uiSnapshotJson), [run?.uiSnapshotJson]);
  const boardJs = snap?.files?.["board.mjs"];
  const stylesCss = snap?.files?.["styles.css"];
  const customHtml = snap?.files?.["index.html"];

  const srcDoc = useMemo(() => {
    if (taskSlug === "react-kanban-bugfix" && boardJs && stylesCss !== undefined) {
      return buildKanbanPreviewSrcDoc(boardJs, stylesCss);
    }
    if (customHtml && customHtml.trim()) {
      return customHtml;
    }
    return null;
  }, [taskSlug, boardJs, stylesCss, customHtml]);

  const checks = run?.evaluation?.checks ?? [];

  return (
    <div
      className={`lane-card ${isChallenger ? "challenger" : ""}`}
      style={{ minHeight: 360 }}
    >
      <div className="lane-header">
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className={isChallenger ? "badge badge-cyan" : "badge"}>
            {isChallenger ? "CHALLENGER UI" : "BASELINE UI"}
          </span>
          <strong style={{ fontSize: 13 }}>
            {run ? run.harnessName : isChallenger ? "Challenger" : "Baseline"}
          </strong>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {run?.evaluation && (
            <span
              className={
                run.evaluation.passed
                  ? "badge badge-emerald mono"
                  : "badge badge-rose mono"
              }
            >
              {run.evaluation.passedChecks}/{run.evaluation.totalChecks} verified
            </span>
          )}
          <span className="badge mono">{run?.status ?? "idle"}</span>
        </div>
      </div>

      {srcDoc ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column" }}>
          <iframe
            title={`${role}-ui-preview`}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            style={{
              width: "100%",
              height: 310,
              border: "none",
              background: "#070b12",
            }}
          />
          <div
            style={{
              padding: "6px 12px",
              borderTop: "1px solid var(--border-subtle)",
              fontSize: 11,
              color: "var(--text-muted)",
              display: "flex",
              justifyContent: "space-between",
            }}
          >
            <span>Interactive preview: click filter pills or ⟲ Todo to test live behavior</span>
            <span className="mono">
              {snap?.updatedAt ? `updated ${new Date(snap.updatedAt).toLocaleTimeString()}` : ""}
            </span>
          </div>
        </div>
      ) : (
        <div style={{ padding: 14, flex: 1 }}>
          {checks.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {checks.map((c) => (
                <div
                  key={c.id}
                  className="event-row"
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                    {c.passed ? (
                      <CheckCircle2 size={13} color="#10b981" />
                    ) : (
                      <XCircle size={13} color="#f43f5e" />
                    )}
                    {c.name}
                  </span>
                  <span className="badge">{c.category}</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ padding: 36, textAlign: "center", color: "var(--text-muted)", fontSize: 12.5 }}>
              Launch a live race or recorded replay to compare rendered UI and interactive behavior side by side.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function SideBySideUiPreview({
  taskSlug,
  baselineRun,
  challengerRun,
}: {
  taskSlug: string;
  baselineRun: LiveRunDoc | null;
  challengerRun: LiveRunDoc | null;
}) {
  return (
    <section className="panel-card" style={{ padding: 14 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Eye size={16} color="var(--accent-cyan)" />
          <h2 style={{ margin: 0, fontSize: 15 }}>Side-by-Side UI Comparison</h2>
          <span className="badge badge-cyan">Live sandbox snapshot</span>
        </div>
        <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          Rendered directly from each agent&apos;s isolated workspace files as they edit them
        </span>
      </div>

      <div className="arena-grid">
        <PreviewPane role="baseline" run={baselineRun} taskSlug={taskSlug} />
        <PreviewPane role="challenger" run={challengerRun} taskSlug={taskSlug} />
      </div>
    </section>
  );
}
