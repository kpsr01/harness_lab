import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { normalizeGitHubSnapshot, readBoundedGitHubArchive } from "../src/lib/workspace/github-snapshot";

function tar(entries: Array<{ name: string; type?: string; body?: string }>): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const header = Buffer.alloc(512);
    header.write(entry.name);
    const body = Buffer.from(entry.body ?? "");
    header.write(body.length.toString(8).padStart(11, "0"), 124);
    header.write(entry.type ?? "0", 156);
    chunks.push(header, body, Buffer.alloc((512 - body.length % 512) % 512));
  }
  chunks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(chunks));
}

const sha = "a".repeat(40);
describe("pinned public GitHub snapshots", () => {
  it("normalizes only GitHub repo names and full commit IDs", () => {
    expect(normalizeGitHubSnapshot({ repository: "https://github.com/example/repo.git", commitSha: sha })).toEqual({ repository: "example/repo", commitSha: sha });
    expect(() => normalizeGitHubSnapshot({ repository: "https://example.com/repo", commitSha: sha })).toThrow();
    expect(() => normalizeGitHubSnapshot({ repository: "example/repo", commitSha: "main" })).toThrow();
  });

  it("returns stable sorted paths without root and permits environment templates", () => {
    const files = readBoundedGitHubArchive(tar([
      { name: "root/", type: "5" },
      { name: "root/src/z.ts", body: "z" },
      { name: "root/.env.example", body: "NAME=\n" },
      { name: "root/src/a.ts", body: "a" },
    ]));
    expect(files.map(f => f.name)).toEqual([".env.example", "src/a.ts", "src/z.ts"]);
    expect(files[1].data.toString()).toBe("a");
  });

  it.each(["root/../outside", "/root/absolute", "root/.env", "root/node_modules/a", "root/.git/config", "root/.gitmodules", "other/file"])("rejects unsafe archive path %s", (name) => {
    expect(() => readBoundedGitHubArchive(tar([{ name: "root/", type: "5" }, { name, body: "x" }]))).toThrow();
  });

  it("rejects symlinks, duplicate paths, and oversized entries", () => {
    expect(() => readBoundedGitHubArchive(tar([{ name: "root/link", type: "2" }]))).toThrow();
    expect(() => readBoundedGitHubArchive(tar([{ name: "root/x" }, { name: "root/X" }]))).toThrow();
    expect(() => readBoundedGitHubArchive(tar([{ name: "root/x", body: "z".repeat(524_289) }]))).toThrow();
  });
});
