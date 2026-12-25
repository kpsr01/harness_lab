import {describe, expect, it} from "vitest";
import {elapsedForDisplay, formatElapsed, isLiveElapsed} from "../src/lib/analysis/live-elapsed";
const run = (status: string, elapsedMs: number, startedAt?: number) => ({status, metrics:{elapsedMs}, startedAt});
describe("comparison clocks", () => {
  it("ticks even without a new Convex message", () => {
    const source = run("running", 0, 1000);
    expect(formatElapsed(elapsedForDisplay(source, 2000), true)).toBe("1s");
    expect(formatElapsed(elapsedForDisplay(source, 3000), true)).toBe("2s");
  });
  it("tracks all active phases", () => {
    for(const status of ["provisioning","running","grading"]) expect(isLiveElapsed(run(status,0,100))).toBe(true);
  });
  it("freezes authoritative stored times after completion, failure, cancellation, and during replay", () => {
    for(const status of ["completed","failed","cancelled"]) {
      expect(elapsedForDisplay(run(status, 4321, 1000), 9000)).toBe(4321);
      expect(isLiveElapsed(run(status,4321,1000))).toBe(false);
    }
    expect(elapsedForDisplay(run("running", 4321,1000), 9000, true)).toBe(4321);
    expect(isLiveElapsed(run("running",4321,1000),true)).toBe(false);
  });
  it("does not guess startup timestamps or show negative elapsed values", () => {
    expect(elapsedForDisplay(null,1000)).toBeNull();
    expect(elapsedForDisplay(run("queued",0), 1000)).toBe(0);
    expect(elapsedForDisplay(run("running",500,2000), 1000)).toBe(500);
    expect(elapsedForDisplay(run("running",-1,2000), 1000)).toBe(0);
    expect(isLiveElapsed(run("running",0,NaN))).toBe(false);
    expect(formatElapsed(4321)).toBe("4.3s");
  });
});
