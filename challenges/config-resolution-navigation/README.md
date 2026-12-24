# Northstar deployment workspace

Local config resolver shared by a CLI, deployment runner, and dev server. Incident NS-104: customer projects silently lose nested timeout settings when deploying through a profile; the runner and preview sometimes disagree; a profile containing false or zero unexpectedly restores inherited defaults.

The existing configuration API and compatibility expectations are documented in docs/config-contract.md; architecture and consumers are described in docs/workspace-map.md. Fix the root cause in the shared configuration package, not isolated callers. Preserve CLI, runner and devserver exports. Include a regression test if practical. All data is local and fictional; no network, secrets, npm packages or cloud resources required.
