import { describe, expect, it } from "vitest";
import type { Account, Asset, MemberBudgetActual, Transaction } from "../../shared/lib/types";
import { budgetByPerson, householdPeople, personTotals, transactionsOfMonth } from "./householdFigures";

const family = [{ id: 1, name: "Alex" }, { id: 2, name: "Sam" }];
const tx = (id: number, amount: string, member_id: number | null, over: Partial<Transaction> = {}) =>
  ({ id, date: "2026-11-10", amount, member_id, member_name: member_id === 9 ? "Pat" : member_id ? family[member_id - 1].name : null, category: "Food", account_id: 1, transfer_counterpart_id: null, ...over }) as Transaction;
const accounts = [
  { id: 1, account_type: "checking", current_balance: "100.00", starting_balance: "0", member_id: 1, member_name: "Alex" },
  { id: 2, account_type: "credit", current_balance: "30.00", starting_balance: "50.00", member_id: 2, member_name: "Sam" },
] as unknown as Account[];
const assets = [{ id: 1, value: "500.00", member_id: null, member_name: null }] as unknown as Asset[];
const actual = (category: string, member_id: number | null, amount: string, budget_group = "flexible") =>
  ({ category, budget_group, budgeted: "100.00", actual: amount, member_id, member_name: member_id ? family[member_id - 1].name : null }) as MemberBudgetActual;

describe("householdPeople", () => {
  it("lists the family, then past members found in the figures once each, then Shared", () => {
    const people = householdPeople(family, [tx(1, "-1", 9), tx(2, "-2", 9), tx(3, "-3", 1)], accounts, assets);
    expect(people).toEqual([...family, { id: 9, name: "Pat" }, { id: null, name: "Shared" }]);
  });

  it("is just Shared with no members and nothing tagged", () => {
    expect(householdPeople([], [], [], [])).toEqual([{ id: null, name: "Shared" }]);
  });

  it("gets nobody extra from budget figures, which only name family members", () => {
    const month = [tx(1, "-1", 9)];
    expect(householdPeople(family, month, accounts, assets, [actual("Food", 1, "5"), actual("Food", null, "5")])).toEqual(householdPeople(family, month, accounts, assets));
  });
});

describe("personTotals", () => {
  it("counts income and spending without transfers or card refunds, and today's net worth", () => {
    const month = [
      tx(1, "50.00", 1), tx(2, "-8.00", 1), tx(3, "-500.00", 1, { category: "Transfer" }), tx(4, "200.00", 1, { transfer_counterpart_id: 77 }),
      tx(5, "12.00", 2, { account_id: 2 }),
    ];
    const totals = personTotals(householdPeople(family, month, accounts, assets), month, accounts, assets);
    expect(totals.map((p) => [p.name, p.income, p.spending, p.netWorth])).toEqual([["Alex", 50, 8, 100], ["Sam", 0, 0, -20], ["Shared", 0, 0, 500]]);
  });
});

describe("budgetByPerson", () => {
  it("groups spending categories in order, each with its plan and rows, and leaves income out", () => {
    const rows = [actual("Rent", 1, "5"), actual("Pay", 1, "9", "income"), actual("Food", null, "2"), actual("Rent", null, "3")];
    expect(budgetByPerson(rows)).toEqual([{ category: "Rent", budgeted: "100.00", rows: [rows[0], rows[3]] }, { category: "Food", budgeted: "100.00", rows: [rows[2]] }]);
    expect(budgetByPerson([actual("Pay", 1, "9", "income")])).toEqual([]);
  });
});

describe("transactionsOfMonth", () => {
  it("keeps only that month", () => {
    expect(transactionsOfMonth([tx(1, "-1", 1), tx(2, "-2", 1, { date: "2026-10-31" })], 2026, 11).map((t) => t.id)).toEqual([1]);
  });
});
