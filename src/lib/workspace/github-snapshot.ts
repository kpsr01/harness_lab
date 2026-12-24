import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";

export interface GitHubSnapshotInput {
  repository: string;
  commitSha: string;
}

const MAX_DOWNLOAD = 3 * 1024 * 1024;
const MAX_EXPANDED = 8 * 1024 * 1024;
const MAX_FILE = 512 * 1024;
const MAX_FILES = 160;

export function normalizeGitHubSnapshot(input: GitHubSnapshotInput) {
  const repo = input.repository.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\.git\/?$/, "").replace(/\/$/, "");
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/.test(repo) ||
      repo.split("/").some((part) => part === "." || part === "..")) {
    throw new Error("Use a public GitHub owner/repository or its HTTPS URL.");
  }
  const commitSha = input.commitSha.trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(commitSha)) throw new Error("Use the full 40-character commit SHA to freeze the starting snapshot.");
  return { repository: repo, commitSha };
}

function stringField(header: Buffer, start: number, end: number) {
  const raw = header.subarray(start, end);
  const endAt = raw.indexOf(0);
  return raw.subarray(0, endAt < 0 ? raw.length : endAt).toString("utf8");
}

function validatePath(relative: string) {
  const parts = relative.split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || /[\\\u0000-\u001f:]/.test(p))) {
    throw new Error("Repository contains an unsupported or unsafe archive path.");
  }
  if (parts.some((p) => /^(?:\.git|\.gitmodules|node_modules|\.next)$/i.test(p) || (/^\.env(?:\..*)?$/i.test(p) && !/^\.env\.(?:example|sample|template)$/i.test(p)))) {
    throw new Error("Repository contains an excluded credential or generated directory/file.");
  }
}

export interface SnapshotFile { name: string; data: Buffer; }

export function readBoundedGitHubArchive(compressed: Buffer): SnapshotFile[] {
  if (compressed.length > MAX_DOWNLOAD) throw new Error("Repository exceeds compressed download limit (3 MB).");
  const archive = gunzipSync(compressed, { maxOutputLength: MAX_EXPANDED });
  const files: SnapshotFile[] = [];
  const seen = new Set<string>();
  let root: string | undefined;
  for (let offset = 0; offset + 512 <= archive.length;) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((x) => x === 0)) break;
    const sizeField = stringField(header, 124, 136).trim();
    if (!/^[0-7]+$/.test(sizeField)) throw new Error("Unsupported tar size.");
    const size = parseInt(sizeField, 8);
    const begin = offset + 512;
    const end = begin + size;
    if (end > archive.length || !Number.isSafeInteger(size)) throw new Error("Truncated archive.");
    offset = begin + Math.ceil(size / 512) * 512;
    const kind = String.fromCharCode(header[156]);
    // Git archives can carry a global commit comment, but no path overrides are allowed.
    if (kind === "g") {
      const text = archive.subarray(begin, end).toString("utf8");
      if (!/^\d+ comment=[a-f0-9]{40}\n$/.test(text)) throw new Error("Unexpected extended archive metadata.");
      continue;
    }
    const prefix = stringField(header, 345, 500);
    const name = [prefix, stringField(header, 0, 100)].filter(Boolean).join("/");
    if (name.startsWith("/") || name.includes("\\") || name.includes("\uFFFD")) throw new Error("Unsafe archive path.");
    const parts = name.replace(/\/$/, "").split("/");
    if (!root) root = parts[0];
    if (parts[0] !== root || parts[0] === "." || parts[0] === "..") throw new Error("Archive does not contain a single repository root.");
    if (parts.length === 1 && kind === "5") continue;
    const relative = parts.slice(1).join("/");
    validatePath(relative);
    if (kind === "5") continue;
    if (kind !== "0" && kind !== "\0") throw new Error("Only regular files and directories are supported (no symlinks or special entries).");
    if (size > MAX_FILE || files.length >= MAX_FILES) throw new Error("Repository exceeds size limits (160 files or 512 KB per file).");
    if (seen.has(relative.toLowerCase())) throw new Error("Duplicate archive path.");
    seen.add(relative.toLowerCase());
    files.push({ name: relative, data: archive.subarray(begin, end) });
  }
  if (!files.length) throw new Error("Repository archive has no eligible files.");
  return files.sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export async function importGitHubSnapshot(input: GitHubSnapshotInput, destination: string): Promise<{repository:string; commitSha:string; snapshotHash:string; files:number}> {
  const normalized = normalizeGitHubSnapshot(input);
  const url = `https://codeload.github.com/${normalized.repository}/tar.gz/${normalized.commitSha}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error", headers: { Accept: "application/gzip" } });
  if (!response.ok || !response.body) throw new Error(`Public GitHub snapshot unavailable (HTTP ${response.status}). Check the repository and full commit SHA.`);
  if (Number(response.headers.get("content-length")) > MAX_DOWNLOAD) throw new Error("Repository exceeds compressed download limit (3 MB).");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_DOWNLOAD) throw new Error("Repository exceeds compressed download limit (3 MB).");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const files = readBoundedGitHubArchive(Buffer.concat(chunks));
  const hasher = crypto.createHash("sha256");
  for (const file of files) {
    const output = path.resolve(destination, file.name);
    if (!output.startsWith(path.resolve(destination) + path.sep)) throw new Error("Snapshot path escaped its workspace.");
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, file.data, { flag: "wx" });
    hasher.update(JSON.stringify([file.name, file.data.length]));
    hasher.update(file.data);
  }
  return { ...normalized, snapshotHash: hasher.digest("hex"), files: files.length };
}
