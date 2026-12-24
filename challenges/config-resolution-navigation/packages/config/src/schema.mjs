export const baseSchema = Object.freeze({
  runtime: ["port","timeoutMs"],
  deploy: ["regions", "dryRun"],
  telemetry: ["enabled", "endpoint"],
  server: ["port", "host"],
});
export const supportedRegions = Object.freeze(["eu-west", "us-east", "ap-south"]);
