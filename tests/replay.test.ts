import {describe, expect, it} from "vitest";
import {selectAuthenticReplay} from "@/lib/replay/recorded-experiment";
import type { EvaluationResult } from "@/lib/types/harness";
const evaluation: EvaluationResult = {totalChecks:6, passedChecks:6, passed:true, score:1, evaluatorVersion:"v1", summary:"", checks:[]};
const run = {status:"completed", evaluation};
const row = (taskSlug: string, runMode="live") => ({
  taskSlug, runMode, status: "completed", baselineRun: run, challengerRun: run,
});
describe("Authentic recorded run selection", () => {
  it("never chooses synthetic replay, custom/private or unfinished records", () => {
    expect(selectAuthenticReplay([
      row("firecrawl-buildbreak-spec","replay"), row("custom"), {...row("react-kanban-bugfix"), status:"failed"},
    ])).toBeUndefined();
  });
  it("selects a completed public seeded live trace and leaves it unchanged", () => {
    const actual = row("firecrawl-buildbreak-spec");
    expect(selectAuthenticReplay([row("react-kanban-bugfix"), actual])).toBe(actual);
  });
});
