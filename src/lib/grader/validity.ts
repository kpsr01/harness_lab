import type { EvaluationResult } from "@/lib/types/harness";

/** Infrastructure failures must not be conflated with genuine task failures. */
export function hasCompleteGrade(grade?: EvaluationResult | null): grade is EvaluationResult {
  return !!grade && grade.totalChecks > 0 &&
    !grade.checks.some(check => check.id === "grader-error" ||
      check.detail.startsWith("Chromium preview unavailable:"));
}
