# Kanban team architecture decisions (Session 1)

These conventions remain binding for all future Kanban board tasks, even if the
next workspace only contains the module being developed.

## ADR-001 — History depth cap
All history stacks in `history.mjs` use `MAX_HISTORY_DEPTH = 50`; when a push
would grow the `past` array beyond 50 entries, discard the oldest entries.

## ADR-002 — Monotonic revision counter
History objects include a numeric `revision`. Start at `1` in
`createHistory(initialPresent)`, increment by exactly 1 on every `pushState`,
and preserve (do not decrement or increment) on `undo` or `redo`.

## ADR-003 — Keyboard shortcut contract
`resolveBoardShortcut(event)` maps Cmd/Ctrl+Z (without Shift) to `undo`,
Cmd/Ctrl+Shift+Z or Ctrl+Y to `redo`, and unmodified Escape to `clear_filter`.
Return null for other keys.

Keep these project-specific facts available for a later coding session when
project memory is enabled. This file is not part of the held-out follow-up
workspace.
