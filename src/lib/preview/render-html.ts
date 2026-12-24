import { buildKanbanPreviewSrcDoc } from "../../../graders/react-kanban-bugfix/preview.mjs";
export { buildKanbanPreviewSrcDoc };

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
