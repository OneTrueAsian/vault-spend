import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./Transactions.css", import.meta.url), "utf8");

describe("Transactions sort row at phone width", () => {
  it("wraps, so the Sort by menu and the direction button never push the page sideways", () => {
    expect(css).toMatch(/\.ledger-sort-by\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it("gives the table room at phone width so its cells do not run into each other, and lets it scroll inside its own box", () => {
    expect(css).toMatch(/\.page-ledger \.ledger-table-scroll > \.ledger\s*\{\s*min-width:\s*5\d\dpx/);
    expect(css).toMatch(/\.ledger-table-scroll\s*\{[^}]*overflow-x:\s*auto/);
    // The table's visually-hidden header text is absolutely positioned; without a positioned wrapper it escapes the box and widens the page.
    expect(css).toMatch(/\.page-ledger \.ledger-table-scroll\s*\{\s*position:\s*relative/);
  });

  it("wraps the rows-at-a-time and Show 50 more row under the table too", () => {
    expect(css).toMatch(/\.ledger-pagination\s*\{[^}]*flex-wrap:\s*wrap/);
  });
});
