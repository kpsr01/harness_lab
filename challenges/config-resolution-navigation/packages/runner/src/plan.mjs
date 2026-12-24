import { resolveConfig } from "../../config/src/index.mjs";
export function createPlan(project, profile) {
 const config = resolveConfig(project,profile);
 return {port:config.runtime?.port, timeoutMs:config.runtime?.timeoutMs, regions:config.deploy?.regions, dryRun:config.deploy?.dryRun, telemetry:config.telemetry?.enabled};
}
