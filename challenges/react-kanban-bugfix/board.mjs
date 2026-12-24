export const COLUMNS = ["todo", "in_progress", "done"];

export function createInitialBoard() {
  return {
    activePriority: "all",
    cards: [
      { id: "c1", title: "Fix auth redirect", column: "todo", priority: "critical", archived: false },
      { id: "c2", title: "Add dark mode tokens", column: "in_progress", priority: "high", archived: false },
      { id: "c3", title: "Audit bundle size", column: "done", priority: "medium", archived: false },
      { id: "c4", title: "Legacy migration script", column: "done", priority: "low", archived: true },
    ],
  };
}

// BUG 1: Mutates state in place and fails to move cards backward from "done"
export function moveCard(state, cardId, targetColumn) {
  if (!COLUMNS.includes(targetColumn)) {
    return state;
  }
  const card = state.cards.find((c) => c.id === cardId);
  if (!card) return state;
  if (card.column === "done" && targetColumn === "todo") {
    return state;
  }
  card.column = targetColumn;
  return state;
}

// BUG 2: Case-sensitive comparison breaks "all" vs "ALL" and mixed-case priorities
export function filterCards(cards, priority) {
  if (priority === "ALL") {
    return cards.filter((c) => !c.archived);
  }
  return cards.filter((c) => !c.archived && c.priority === priority);
}

// BUG 3: Counts archived cards in column totals
export function getColumnCounts(cards) {
  const counts = { todo: 0, in_progress: 0, done: 0 };
  for (const card of cards) {
    if (counts[card.column] !== undefined) {
      counts[card.column] += 1;
    }
  }
  return counts;
}
