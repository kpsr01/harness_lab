/**
 * Held-out follow-up task for the Kanban board codebase.
 * Implement immutable undo/redo history and keyboard shortcut resolution.
 */

export function createHistory(initialPresent) {
  return { past: [], present: initialPresent, future: [] };
}

export function pushState(history, _nextPresent) {
  return history;
}

export function undo(history) {
  return history;
}

export function redo(history) {
  return history;
}

export function resolveBoardShortcut(_event) {
  return null;
}
