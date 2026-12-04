import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./AccountsCards.css", import.meta.url), "utf8");

describe("Accounts page layout at phone width (VS-152)", () => {
  // Each column is a grid whose single column is `auto`, so a group card's own minimum width (its balance and
  // action buttons) can push the column wider than the page. The column's track must be allowed to shrink.
  it("lets each column's single track shrink to the column instead of growing to its widest card", () => {
    expect(css).toMatch(/\.accounts-view \.accounts-column\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  });

  it("lets a group header wrap, so a long total such as '$328,294.51 owed' drops under the name instead of past the card's edge", () => {
    expect(css).toMatch(/\.account-group-head\s*\{[^}]*flex-wrap:\s*wrap/);
  });

  it("lets a group card shrink inside its column", () => {
    expect(css).toMatch(/\.accounts-view \.accounts-column > \.account-group\s*\{[^}]*min-width:\s*0/);
  });
});
