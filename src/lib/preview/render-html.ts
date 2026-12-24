export function buildKanbanPreviewSrcDoc(
  boardMjs: string,
  stylesCss: string,
): string {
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
<title>Harness Lab — Kanban Live Preview</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 14px;
    background: #09090b;
    color: #e4e4e7;
    font-family: system-ui, -apple-system, sans-serif;
    font-size: 13px;
  }
  .board-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .board-title { font-weight: 700; font-size: 13.5px; color: #fafafa; }
  .filter-bar { display: flex; gap: 6px; flex-wrap: wrap; }
  .columns-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .col { background: #111114; border: 1px solid #27272a; border-radius: 8px; padding: 10px; min-height: 210px; }
  .col-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #a1a1aa; font-weight: 700; }
  .col-count { background: #27272a; color: #fafafa; padding: 1px 7px; border-radius: 999px; font-family: monospace; }
  .card { background: #18181b; border: 1px solid #27272a; border-radius: 6px; padding: 8px; margin-bottom: 8px; }
  .card-title { font-weight: 600; font-size: 12px; color: #fafafa; }
  .card-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-top: 6px; gap: 4px; }
  .prio { font-size: 10px; text-transform: uppercase; padding: 1px 6px; border-radius: 4px; background: #27272a; color: #e4e4e7; font-weight: 600; }
  .move-btn { background: #27272a; color: #e4e4e7; border: 1px solid #3f3f46; border-radius: 4px; padding: 2px 6px; font-size: 11px; cursor: pointer; white-space: nowrap; }
  .move-btn:hover { background: #3f3f46; color: #fff; }
  .err-box { background: rgba(239,68,68,0.12); border: 1px solid rgba(239,68,68,0.45); color: #fca5a5; padding: 10px; border-radius: 6px; font-family: monospace; font-size: 11.5px; }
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
                '<div style="display:flex;gap:4px;flex-wrap:nowrap;">' + leftBtn + rightBtn + backToTodoBtn + '</div>' +
              '</div>' +
            '</div>';
          }).join("");

          return '<div class="col">' +
            '<div class="col-head"><span>' + (LABELS[col] || col) + '</span><span class="col-count">' + (counts[col] ?? 0) + '</span></div>' +
            (cardsHtml || '<div style="color:#52525b;font-size:11px;padding:6px 0;">No visible cards</div>') +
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

function resolveWorkspaceAsset(
  files: Record<string, string>,
  rawPath: string,
): string | null {
  const cleaned = rawPath
    .trim()
    .split("?")[0]
    .split("#")[0]
    .replace(/^\.?\//, "");
  if (!cleaned || /^https?:\/\//i.test(rawPath) || rawPath.startsWith("//")) {
    return null;
  }
  if (files[cleaned] !== undefined) return files[cleaned];
  const base = cleaned.split("/").pop();
  if (base) {
    const match = Object.entries(files).find(
      ([k]) => k === base || k.endsWith(`/${base}`),
    );
    if (match) return match[1];
  }
  return null;
}

/**
 * Inlines local workspace CSS and JS assets referenced by an HTML document so
 * multi-file HTML/CSS/JS apps built by agents render live inside srcDoc iframes
 * and /api/preview/[runId].
 */
export function buildCustomHtmlPreviewSrcDoc(
  files: Record<string, string>,
): string | null {
  const htmlEntry =
    files["index.html"] !== undefined
      ? ["index.html", files["index.html"]]
      : Object.entries(files).find(([name, body]) =>
          /\.html?$/i.test(name) && body.trim().length > 0,
        );
  if (!htmlEntry) return null;

  let html = htmlEntry[1];
  if (!html.trim()) return null;

  // Inline local <link rel="stylesheet" href="...">
  html = html.replace(
    /<link\b[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*\/?>/gi,
    (fullTag, href: string) => {
      const css = resolveWorkspaceAsset(files, href);
      return css !== null ? `<style>\n${css}\n</style>` : fullTag;
    },
  );
  html = html.replace(
    /<link\b[^>]*href=["']([^"']+)["'][^>]*rel=["']stylesheet["'][^>]*\/?>/gi,
    (fullTag, href: string) => {
      const css = resolveWorkspaceAsset(files, href);
      return css !== null ? `<style>\n${css}\n</style>` : fullTag;
    },
  );

  // Inline local <script src="..."></script>
  html = html.replace(
    /<script\b([^>]*)src=["']([^"']+)["']([^>]*)>\s*<\/script>/gi,
    (fullTag, before: string, src: string, after: string) => {
      const js = resolveWorkspaceAsset(files, src);
      if (js === null) return fullTag;
      const safeJs = js.replace(/<\/script>/gi, "<\\/script>");
      const attrs = `${before}${after}`.trim();
      return `<script${attrs ? ` ${attrs}` : ""}>\n${safeJs}\n</script>`;
    },
  );

  return html;
}

export function buildLivePreviewSrcDoc(
  taskSlug: string,
  files?: Record<string, string>,
): string | null {
  if (!files) return null;
  if (
    taskSlug === "react-kanban-bugfix" &&
    files["board.mjs"] &&
    files["styles.css"] !== undefined
  ) {
    return buildKanbanPreviewSrcDoc(files["board.mjs"], files["styles.css"]);
  }
  return buildCustomHtmlPreviewSrcDoc(files);
}
