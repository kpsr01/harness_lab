import { describe,expect,it } from "vitest";
import { EXAMPLES, createExample } from "@/lib/modules/examples";
import { computeHarnessDiff,validateModuleOptions } from "@/lib/modules/registry";

describe("home page examples",()=>{
  it.each(EXAMPLES)("changes exactly one tool: $id",lab=>{
    const preset=createExample(lab.id);
    expect(preset.task).toBe(lab.task);
    expect(preset.memoryMode).toBe(lab.memoryMode);
    expect(preset.baseline.model).toEqual(preset.challenger.model);
    expect(preset.baseline.budgets).toEqual(preset.challenger.budgets);
    expect(computeHarnessDiff(preset.baseline,preset.challenger)).toHaveLength(1);
    expect(validateModuleOptions(preset.challenger.enabledModules,preset.challenger.moduleOptions)).toEqual(preset.challenger.moduleOptions);
  });
  it("isolates Anchor Browser as the only change",()=>{
    const {baseline,challenger}=createExample("browser");
    expect(baseline.enabledModules).toEqual([]);
    expect(challenger.enabledModules).toEqual(["anchor_browser"]);
    expect(challenger.moduleOptions.anchor_browser.viewportWidth).toBe(360);
    expect(challenger.moduleOptions.anchor_browser.inspectionMode).toBe(1);
  });
});
