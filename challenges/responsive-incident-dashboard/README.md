# Signal incident desk — mobile release blocker
The shipped dashboard has layout and state regressions. Repair the real HTML app in index.html. Preserve the generated data, filters, incident IDs, and inspection workflow. No dependencies, external sites or APIs.
- At 390px and 768px viewport widths, the entire dashboard must fit without horizontal scrolling. Filter controls must remain fully visible and clickable. Desktop retains a two-column incident grid.
- All open, Critical, Warning and Resolved must show the correct records and count. Resolved records never appear in open/critical/warning results. The selected filter alone must have aria-pressed=true and visibly distinct background.
- The Inspect dialog must open the selected incident, show its complete wrap-safe trace ID on mobile, stay within the viewport, and close using Close or Escape.
- Inspect the actual rendered UI before and after where browser tooling is available. Exercise multiple filters and the open dialog; a single static snapshot cannot prove these states. Verify edits, not just describe them.
