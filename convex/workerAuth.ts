import { v } from "convex/values";

export const workerTokenArg = v.optional(v.string());

export function sameToken(left: string | undefined, right: string | undefined): boolean {
  if (!left || !right || left.length !== right.length) return false;
  let mismatch = 0;
  for (let i = 0; i < left.length; i++) mismatch |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return mismatch === 0;
}
export function requireWorkerToken(provided: string | undefined): void {
  const expected = process.env.HARNESS_LAB_WORKER_TOKEN?.trim();
  if (!expected || expected.length < 32 || !sameToken(provided, expected)) {
    throw new Error("Unauthorized worker request.");
  }
}
