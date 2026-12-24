import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getTaskBySlug } from "@/lib/challenges/catalog";

const fixtures = [
  ["billing-idempotency-regression", "96f404f42ccb86ff79374e567708b9d8f44d30f0674a8bb435cf86a99787ffe9", 4, 8],
  ["config-resolution-navigation", "49a5d60aaca69125009218027aa64726f16a24ecc13e6c29c3ba0dc10ae68d6f", 1, 10],
  ["queue-recovery-holdout", "db44c360e0aa25f827b20dc1e7ac1c15821f608fd06d60ef580a6cb65708ccad", 2, 8],
] as const;

describe("frozen coding benchmark pack", () => {
  for (const [slug, hash, passed, total] of fixtures) {
    it(`${slug} has an immutable starter and a meaningful independent grader`, () => {
      const task = getTaskBySlug(slug);
      expect(task).toBeDefined();
      expect(task!.snapshotHash).toBe(hash);
      expect(task!.defaultMemoryMode).toBe("cold");
      const result = JSON.parse(execFileSync(process.execPath, [path.join(task!.graderDir, "grade.mjs"), task!.workspaceDir], {encoding:"utf8", timeout: 5000}));
      expect(result.passed).toBe(false);
      expect(result.evaluatorVersion).toBe(task!.evaluatorVersion);
      expect(result.totalChecks).toBe(total);
      expect(result.passedChecks).toBe(passed);
      expect(result.checks.length).toBe(total);
      expect(new Set(result.checks.map((c: { id: string }) => c.id)).size).toBe(total);
    });
  }
});
