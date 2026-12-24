import { describe,expect,it } from "vitest";
import { SPONSOR_LABS, createSponsorLab } from "@/lib/modules/sponsor-labs";
import { computeHarnessDiff,validateModuleOptions } from "@/lib/modules/registry";
import { eventOutcome } from "@/lib/partners/public-evidence";

describe("judge-facing sponsor labs",()=>{
  it.each(SPONSOR_LABS)("loads exactly one changed capability: $name",lab=>{
    const preset=createSponsorLab(lab.id);
    expect(preset.task).toBe(lab.task);
    expect(preset.memoryMode).toBe(lab.memoryMode);
    expect(preset.baseline.model).toEqual(preset.challenger.model);
    expect(preset.baseline.budgets).toEqual(preset.challenger.budgets);
    expect(computeHarnessDiff(preset.baseline,preset.challenger)).toHaveLength(1);
    expect(validateModuleOptions(preset.challenger.enabledModules,preset.challenger.moduleOptions)).toEqual(preset.challenger.moduleOptions);
  });
  it("compares both Anchor modes without removing the browser",()=>{
    const {baseline,challenger}=createSponsorLab("browser");
    expect(baseline.enabledModules).toEqual(["anchor_browser"]);
    expect(challenger.enabledModules).toEqual(baseline.enabledModules);
    expect(baseline.moduleOptions.anchor_browser.inspectionMode).toBe(0);
    expect(baseline.moduleOptions.anchor_browser.viewportWidth).toBe(390);
    expect(challenger.moduleOptions.anchor_browser.viewportWidth).toBe(390);
    expect(challenger.moduleOptions.anchor_browser.inspectionMode).toBe(1);
  });
  it("does not count a tool start, configuration, or model claim as proof",()=>{
    expect(eventOutcome({kind:"tool_start",title:"call browser_code",toolName:"browser_code",timestamp:1})).toBeUndefined();
    expect(eventOutcome({kind:"browser",title:"Anchor Browser error",toolName:"browser_code",timestamp:2})).toEqual({partner:"anchorbrowser",ok:false});
    expect(eventOutcome({kind:"browser",title:"Anchor Browser: preview",toolName:"browser_code",timestamp:3})).toEqual({partner:"anchorbrowser",ok:true});
  });
});
