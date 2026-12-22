import { expect, test } from "vitest";
import { sinceFirstChange } from "./sinceFirstChange";

const at = (...balances: string[]) => balances.map((balance) => ({ balance }));

test("drops the flat run before the first change, keeping where it started", () => {
  expect(sinceFirstChange(at("5", "5", "5", "8", "8"))).toEqual(at("5", "8", "8"));
});

test("a history that never changed has nothing to chart", () => {
  expect(sinceFirstChange(at("5", "5", "5"))).toHaveLength(1);
  expect(sinceFirstChange([])).toHaveLength(0);
});
