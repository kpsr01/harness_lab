import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { HarnessConfig, TaskManifest } from "../types/harness";

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(
    Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
  return value;
}
export function fingerprint(value: unknown): string {
  return crypto.createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}
export function harnessFingerprint(harness: HarnessConfig): string {
  return fingerprint(harness);
}
function directoryHash(dir: string): string {
  const entries: [string, string][] = [];
  function walk(root: string, prefix = "") {
    for (const entry of fs.readdirSync(root, {withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))) {
      if (entry.name === "node_modules" || entry.name === ".git") continue;
      const rel = prefix + entry.name;
      const filename = path.join(root, entry.name);
      if (entry.isDirectory()) walk(filename, rel + "/");
      else if (entry.isFile()) entries.push([rel, crypto.createHash("sha256").update(fs.readFileSync(filename)).digest("hex")]);
      else throw new Error("Non-regular evaluator file.");
    }
  }
  walk(dir);
  return fingerprint(entries);
}
export function freezeTask(task: TaskManifest) {
  const manifest = { slug: task.slug, snapshotHash: task.snapshotHash, baseCommit: task.baseCommit,
    evaluatorVersion: task.evaluatorVersion, evaluatorHash: directoryHash(task.graderDir), instructionsHash: fingerprint(task.instructions) };
  return {...manifest, fingerprint:fingerprint(manifest)};
}

/** A redeploy during a study must never silently change harness runtime semantics. */
export function runtimeFingerprint():string{
  const revision=process.env.VERCEL_GIT_COMMIT_SHA?.trim()||process.env.VERCEL_DEPLOYMENT_ID?.trim()||process.env.HARNESS_LAB_RUNTIME_REVISION?.trim();
  if(!revision||!/^[a-zA-Z0-9._-]{6,128}$/.test(revision))throw new Error("A deployment build revision is required for immutable Evolution studies.");
  return fingerprint({revision,policy:"evolution-policy@1"});
}
