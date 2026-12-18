import { describe, expect, it } from "vitest";
import { ownAndOwe, propertyFigures } from "./ownOwe";
import type { Account, Asset } from "../../shared/lib/types";

const account = (id: number, account_type: string, current_balance: string, starting_balance = "0.00") =>
  ({ id, name: `A${id}`, account_type, current_balance, starting_balance }) as Account;
const asset = (id: number, name: string, value: string) => ({ id, name, value }) as Asset;

describe("ownAndOwe", () => {
  it("splits the accounts and property by kind, with the page's labels and colours", () => {
    const figures = ownAndOwe([account(1, "checking", "100.00"), account(2, "investment", "300.00"), account(3, "credit", "400.00", "1000.00")], 50);
    expect(figures).toEqual({
      assetsTotal: 450, liabilities: -600, netWorth: -150,
      ownKinds: [
        { label: "Investments and other", amount: 300, color: "var(--cat-1)" },
        { label: "Cash and savings", amount: 100, color: "var(--cat-2)" },
        { label: "Property and valuables", amount: 50, color: "var(--cat-3)" },
      ],
      oweKind: { label: "Cards and loans", amount: 600, color: "var(--cat-5)" },
    });
  });

  it("leaves out kinds with nothing in them, and keeps an overpaid card's negative owed figure", () => {
    const figures = ownAndOwe([account(3, "credit", "1200.00", "1000.00")], 0);
    expect(figures.ownKinds).toEqual([]);
    expect(figures.oweKind.amount).toBe(-200);
    expect(figures.netWorth).toBe(200);
  });
});

describe("propertyFigures", () => {
  it("totals the property and sorts it by value, then name", () => {
    const figures = propertyFigures([asset(1, "Boat", "5.00"), asset(2, "Car", "10.00"), asset(3, "Art", "5.00")]);
    expect(figures.total).toBe(20);
    expect(figures.sorted.map((a) => a.name)).toEqual(["Car", "Art", "Boat"]);
  });
});
