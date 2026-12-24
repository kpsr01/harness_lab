import { supportedRegions } from "../../config/src/schema.mjs";
export const regionHealth = regions => regions.map(region => ({region, supported:supportedRegions.includes(region)}));
