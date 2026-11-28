import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./Transactions.css", import.meta.url), "utf8");
const phone = css.slice(css.indexOf("/* VS-153"));

describe("Auto-linked review rows at phone width (VS-153)", () => {
  it("puts the date and amount on one line, the account names under them, and the buttons last, so nothing overlaps", () => {
    expect(phone).toMatch(/@media \(max-width:\s*520px\)/);
    expect(phone).toMatch(/\.autolink-review-row\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/);
    expect(phone).toMatch(/\.autolink-review-row > \.transfer-review-what\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    expect(phone).toMatch(/\.autolink-review-row > \.autolink-review-actions\s*\{[^}]*grid-column:\s*1\s*\/\s*-1[^}]*justify-content:\s*flex-end/);
  });

  it("lets long account names break instead of pushing the row wider than the dialog", () => {
    expect(phone).toMatch(/\.autolink-review-row > \.transfer-review-what\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });
});
