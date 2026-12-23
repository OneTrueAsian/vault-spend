/** Tables with four or more columns cannot fit a phone: their cells squeeze to a letter or two a line.
 * Mark each one to be stacked by Phone.css, and give every cell its column's heading to show beside it. */
const OWN_LAYOUT = ".sr-only table, .calendar-grid, .recurring-table, .ledger-table-scroll table";

/** The heading as it appears: without sort arrows or words that are only for screen readers. */
function shownText(cell: HTMLTableCellElement): string {
  const copy = cell.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".sr-only").forEach((hidden) => hidden.remove());
  return (copy.textContent ?? "").replace(/[▲▼]/g, "").trim();
}

function stack(table: HTMLTableElement): void {
  if (table.matches(OWN_LAYOUT)) return;
  const head = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!head || head.cells.length < 4) return;
  const labels = [...head.cells].map(shownText);
  table.classList.add("phone-stacked");
  for (const body of [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])]) {
    for (const row of body.rows) {
      let column = 0;
      for (const cell of row.cells) {
        // A cell across several columns (an editor, a note) has no one heading.
        if (cell.colSpan === 1 && labels[column]) cell.setAttribute("data-label", labels[column]);
        column += cell.colSpan;
      }
    }
  }
}

/** Stacks the wide tables under `root`, now and as screens change. Returns the function that stops watching. */
export function stackWideTables(root: HTMLElement): () => void {
  const run = () => root.querySelectorAll("table").forEach(stack);
  run();
  // Only nodes are watched: the class and labels set here are attributes, so this cannot loop.
  const observer = new MutationObserver(run);
  observer.observe(root, { childList: true, subtree: true });
  return () => observer.disconnect();
}
