export const MAX_CONCURRENT_EXPERIMENTS = 2;

export const activeControllers = new Map<string, AbortController>();

export function cancelRunningExperiment(experimentId: string): boolean {
  const controller = activeControllers.get(experimentId);
  if (!controller) return false;
  controller.abort();
  return true;
}

export function getActiveExperimentCount(): number {
  return activeControllers.size;
}
