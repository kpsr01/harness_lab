export interface DiffLine {
  type: "context" | "add" | "remove";
  text: string;
}

/**
 * Computes a clean, compact line-by-line unified diff between two text versions
 * with surrounding context lines so judges can inspect actual sandbox edits.
 */
export function buildUnifiedDiff(
  filename: string,
  beforeText: string,
  afterText: string,
  contextLines = 2,
): string {
  if (beforeText === afterText) return "";

  const a = beforeText.split("\n");
  const b = afterText.split("\n");

  // Cap DP table for very large files to keep worker fast & bounded
  if (a.length * b.length > 250_000) {
    return [
      `--- a/${filename}`,
      `+++ b/${filename}`,
      `@@ -1,${a.length} +1,${b.length} @@`,
      ...a.slice(0, 12).map((l) => `-${l}`),
      ...b.slice(0, 24).map((l) => `+${l}`),
    ].join("\n");
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const raw: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: "context", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: "remove", text: a[i] });
      i++;
    } else {
      raw.push({ type: "add", text: b[j] });
      j++;
    }
  }
  while (i < m) {
    raw.push({ type: "remove", text: a[i++] });
  }
  while (j < n) {
    raw.push({ type: "add", text: b[j++] });
  }

  // Keep only changed lines plus nearby context lines
  const keep = new Uint8Array(raw.length);
  for (let k = 0; k < raw.length; k++) {
    if (raw[k].type !== "context") {
      const start = Math.max(0, k - contextLines);
      const end = Math.min(raw.length - 1, k + contextLines);
      for (let c = start; c <= end; c++) keep[c] = 1;
    }
  }

  const out: string[] = [`--- a/${filename}`, `+++ b/${filename}`];
  let skipping = false;
  for (let k = 0; k < raw.length; k++) {
    if (!keep[k]) {
      if (!skipping) {
        out.push("@@ ... @@");
        skipping = true;
      }
      continue;
    }
    skipping = false;
    const line = raw[k];
    const prefix = line.type === "add" ? "+" : line.type === "remove" ? "-" : " ";
    out.push(`${prefix}${line.text}`);
  }

  return out.join("\n");
}
