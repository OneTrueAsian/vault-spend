import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// VS-115: one 12-column grid. jsdom has no layout, so this reads the rules; geometry needs a desktop check.
const css = readFileSync(new URL("./DashboardCards.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const controlsCss = readFileSync(new URL("../budgets/BudgetAndGoals.css", import.meta.url), "utf8");

/** The text between the braces of the block whose header starts at `header`. */
function block(header: string): string {
  const start = css.indexOf(header);
  expect(start, header).toBeGreaterThanOrEqual(0);
  const open = css.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unclosed ${header}`);
}

/** The span each width gets from the rules in `text` (later rules win, as in the cascade). */
function spans(text: string): Record<number, number> {
  const out: Record<number, number> = {};
  for (const m of text.matchAll(/([^{}]+)\{\s*grid-column:\s*span (\d+);?\s*\}/g)) {
    for (const w of m[1].matchAll(/\.dashboard-grid > \[data-card-width(?:="(\d+)")?\]/g)) {
      for (const width of w[1] ? [Number(w[1])] : [3, 4, 6, 8, 12]) out[width] = Number(m[2]);
    }
  }
  return out;
}

describe("Dashboard grid styles (VS-115)", () => {
  it("is twelve equal columns with cards as tall as their own content", () => {
    const grid = block(".dashboard-grid {");
    expect(grid).toMatch(/display:\s*grid/);
    expect(grid).toMatch(/grid-template-columns:\s*repeat\(12,\s*minmax\(0,\s*1fr\)\)/);
    expect(grid).toMatch(/align-items:\s*start/);
    expect(css).not.toMatch(/\.dashboard-grid[^{]*\{[^}]*container-type/);
  });

  it("packs cards into the space under a short card: one-pixel rows, dense placement, no row gap (usePackedGrid sets each card's span)", () => {
    const grid = block(".dashboard-grid {");
    expect(grid).toMatch(/grid-auto-rows:\s*1px/);
    expect(grid).toMatch(/grid-auto-flow:\s*row dense/);
    expect(grid).toMatch(/row-gap:\s*0/);
  });

  it("spans each card by its width, narrows at 1180px and goes to one column at 820px", () => {
    expect(spans(css.slice(0, css.indexOf("@media (max-width: 1180px)")))).toEqual({ 3: 3, 4: 4, 6: 6, 8: 8, 12: 12 });
    expect(spans(block("@media (max-width: 1180px)"))).toEqual({ 3: 6, 4: 12, 6: 12, 8: 12, 12: 12 });
    expect(spans(block("@media (max-width: 820px)"))).toEqual({ 3: 12, 4: 12, 6: 12, 8: 12, 12: 12 });
    expect(css.indexOf("@media (max-width: 820px)")).toBeGreaterThan(css.indexOf("@media (max-width: 1180px)"));
  });

  it("gives the detail panel and the hidden-accounts note a whole row", () => {
    expect(css).toMatch(/\.dashboard-grid > \.stat-detail-panel,\s*\.dashboard-grid > \.hidden-accounts-note\s*\{[^}]*grid-column:\s*1 \/ -1/);
  });

  it("wraps the layout toolbar, so + Save as never sits on the Layout menu in a narrow window", () => {
    expect(controlsCss).toMatch(/\.dashboard-toolbar \{[^}]*flex-wrap:\s*wrap/);
  });

  it("keeps the small square size to the card's own buttons, not the size menu", () => {
    expect(controlsCss).toMatch(/\.dashboard-widget-controls > button \{/);
    expect(controlsCss).not.toMatch(/\.dashboard-widget-controls button \{/);
  });
});
