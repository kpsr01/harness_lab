# Effective configuration (contract v1)

resolveConfig(project, profileName) returns the complete configuration object. A project has defaults, settings, and profiles (a dictionary of named records with optional extends string and settings object).

Priority, low to high:
1. project.defaults (if absent, {})
2. project.settings (if absent, {})
3. requested profile's oldest ancestor, then each descendant, ending with requested profile.
If profileName is omitted or null, apply only defaults and project settings. If a requested profile or ancestor doesn't exist, throw Error whose message includes its name. Throw Error containing "cycle" for any cycle in profile inheritance.

All layers recursively merge plain object values. Arrays are replaced wholesale, not concatenated. Scalars including false, zero, empty string and null are explicit values, not absence. A higher-level object may replace a lower scalar or null, and vice versa. Missing keys inherit. Do not mutate input objects/arrays or share mutable nested references in result; each call yields independent output. Dangerous property names (__proto__, prototype, constructor) anywhere in a layer must be ignored, even in nested arrays/objects.

CLI rendering returns the full effective config. Deployment runner returns runtime.port, runtime.timeoutMs, deploy.regions, deploy.dryRun, and telemetry.enabled as {port, timeoutMs, regions, dryRun, telemetry}. Devserver returns server.port, server.host, and telemetry.enabled as {port, host, telemetry}. These public outputs must remain unchanged.
