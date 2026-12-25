import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLivePreviewSrcDoc } from "@/lib/preview/render-html";
import { getTaskBySlug } from "@/lib/challenges/catalog";

const fixtures = [
  ["frontend-forge-build","d54bade47dc8af89696f7adea7a29768c2e44112cb4b21adb168e2e449329309",0,10],
  ["clinic-accessibility-repair","bcda302004a5f2d475f8c56c33094b6332c92bebd24b62d89f0d122f64ca6d31",1,11],
] as const;
const chromium = process.env.HARNESS_LAB_CHROMIUM_PATH;

describe("original visual coding tasks inspired by Frontend Forge", () => {
  for(const [slug,hash,starterScore,total] of fixtures){
    it(`${slug}: frozen isolated workspace and hidden grader`,()=>{
      const task=getTaskBySlug(slug)!;
      expect(task.snapshotHash).toBe(hash);
      expect(task.defaultMemoryMode).toBe("cold");
      expect(task.workspaceDir).not.toBe(task.graderDir);
      expect(fs.readdirSync(task.workspaceDir).sort()).toEqual(["README.md","index.html"]);
      expect(fs.existsSync(path.join(task.graderDir,"grade.mjs"))).toBe(true);
      expect(task.recommendedModules).toContain("anchor_browser");
      const html = fs.readFileSync(path.join(task.workspaceDir,"index.html"),"utf8");
      expect(buildLivePreviewSrcDoc(slug,{"index.html":html})).toBe(html);
    });
    it.skipIf(!chromium)(`${slug}: starter misses checks and original reference passes all ${total}`,()=>{
      const task=getTaskBySlug(slug)!;
      const grade=(workspace:string)=>JSON.parse(execFileSync(process.execPath,[path.join(task.graderDir,"grade.mjs"),workspace],{encoding:"utf8",timeout:60_000,env:{...process.env,HARNESS_LAB_CHROMIUM_PATH:chromium}}));
      const starter=grade(task.workspaceDir);
      const reference=grade(path.join(process.cwd(),"tests","fixtures","ui-forge",slug));
      for(const result of [starter,reference]){
        expect(result.evaluatorVersion).toBe(task.evaluatorVersion);
        expect(result.totalChecks).toBe(total);
        expect(new Set(result.checks.map((check:{id:string})=>check.id)).size).toBe(total);
      }
      expect(starter.passedChecks,JSON.stringify(starter.checks)).toBe(starterScore);
      expect(starter.passed).toBe(false);
      expect(reference.passedChecks,JSON.stringify(reference.checks.filter((c:{passed:boolean})=>!c.passed))).toBe(total);
      expect(reference.passed).toBe(true);
    },130_000);
  }
});
