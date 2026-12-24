import { resolveConfig } from "../../config/src/index.mjs";
export function previewOptions(project, profile) {
 const config=resolveConfig(project,profile);
 return {port:config.server?.port,host:config.server?.host,telemetry:config.telemetry?.enabled};
}
