// On a phone, a box that only ever takes a positive amount should bring up the number pad. Boxes that
// take a minus sign (goal contributions, recurring bills) are left alone: the iPhone pad has none.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const lines = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").split("\n");
const decimalCount = (file: string, marker: string) =>
  lines(file).filter((line) => line.includes(marker) && line.includes('inputMode="decimal"')).length;

test("goal targets, monthly goal amounts and new budget amounts use the number pad", () => {
  expect(decimalCount("./BucketsView.tsx", "setTarget(e.target.value)")).toBe(2);
  expect(decimalCount("./BucketsView.tsx", "setSinkingAmount(e.target.value)")).toBe(2);
  expect(decimalCount("./BudgetView.tsx", 'placeholder="Monthly amount"')).toBe(1);
  expect(decimalCount("./BucketsView.tsx", "negative = withdrawal")).toBe(0);
});
