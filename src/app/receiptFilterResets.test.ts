// Everywhere App replaces the ledger's filters (drill-downs, Dashboard tiles, opening a payment) must also turn
// "Has receipts" off, or the rows being asked for could be hidden (VS-47). App has no render harness, so this
// reads its source: each replacement sets the tag filter, and must set this one beside it.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

it("turns the receipts filter off wherever the tag filter is replaced", () => {
  const source = readFileSync(resolve(__dirname, "App.tsx"), "utf8");
  const tagResets = source.match(/^\s*setFilterTag\(.*\);/gm) ?? [];
  const paired = source.match(/^\s*setFilterTag\(.*\);\r?\n\s*setOnlyWithReceipts\(false\);/gm) ?? [];
  expect(tagResets.length).toBeGreaterThanOrEqual(3);
  expect(paired).toHaveLength(tagResets.length);
});
