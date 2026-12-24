import { mergeLayer } from "./merge.mjs";
import { getProfileSettings } from "./profile.mjs";
export function resolveConfig(project, profileName) {
  return mergeLayer(mergeLayer(project.defaults ?? {}, project.settings ?? {}), getProfileSettings(project.profiles ?? {}, profileName));
}
