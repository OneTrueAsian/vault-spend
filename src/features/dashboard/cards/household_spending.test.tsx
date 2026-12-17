// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Account, Asset, FamilyMember, MemberBudgetActual, Transaction } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { formatAmount } from "../../../shared/lib/format";
import { HouseholdView } from "../../household/HouseholdView";
import { householdSpendingCard } from "./household_spending";
import type { CardContext } from "./types";

const members = [{ id: 1, name: "Alex" }, { id: 2, name: "Sam" }] as FamilyMember[];
const names: Record<number, string> = { 1: "Alex", 2: "Sam", 9: "Pat" };
const tx = (id: number, amount: string, member_id: number | null, over: Partial<Transaction> = {}) =>
  ({ id, date: "2026-11-10", description: `Shop ${id}`, amount, member_id, member_name: member_id ? names[member_id] : null, category: "Food", account_id: 1, transfer_counterpart_id: null, ...over }) as Transaction;
const accounts = [
  { id: 1, name: "Checking", account_type: "checking", current_balance: "100.00", starting_balance: "0", member_id: 1, member_name: "Alex" },
  { id: 2, name: "Visa", account_type: "credit", current_balance: "30.00", starting_balance: "50.00", member_id: 2, member_name: "Sam" },
] as unknown as Account[];
const assets = [{ id: 1, name: "Home", value: "500.00", member_id: null, member_name: null }] as unknown as Asset[];
const transactions = [
  tx(1, "2000.00", 1, { category: "Income" }), tx(2, "-80.00", 1), tx(3, "-900.00", 1, { category: "Transfer" }), tx(4, "15.00", 2, { account_id: 2 }),
  tx(5, "-45.50", 9, { category: "Fuel" }), tx(6, "-10.00", null), tx(7, "-999.00", 2, { date: "2026-10-31" }),
];
const household = (over: Partial<NonNullable<CardContext["household"]>> = {}) => ({ monthLabel: "November 2026", year: 2026, month: 11, memberActuals: null, failed: false, ...over });
const ctx = (over: Partial<CardContext> = {}): CardContext => ({
  accounts, assets, transactions, familyMembers: members, reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), household: household(), ...over,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const show = (node: ReactNode) => act(() => root.render(node));
const card = (over: Partial<CardContext> = {}) => show(<div className="card">{householdSpendingCard.render(ctx(over), "summary")}</div>);
const texts = (scope: ParentNode, selector: string) => [...scope.querySelectorAll(selector)].map((e) => e.textContent);
const figures = () => ({
  rows: texts(container, ".stacked-rows-label"), totals: texts(container, ".stacked-rows-total"), values: texts(container, ".stacked-rows-wrap tbody tr"),
  ticks: container.querySelectorAll(".stacked-rows-tick").length, notes: texts(container, "[data-spending-note]"),
  month: [...container.querySelectorAll("[data-month-by-person] tr")].map((tr) => texts(tr, "th, td")),
});

describe("Spending by person card", () => {
  it("shows the page's bars, notes and Income and Spending table", () => {
    show(<HouseholdView transactions={transactions} accounts={accounts} assets={assets} familyMembers={members} memberBudgetActuals={[]}
      monthLabel="November 2026" year={2026} month={11} onPrevMonth={vi.fn()} onNextMonth={vi.fn()} onManageMembers={vi.fn()} onRenameMember={vi.fn()}
      onRemoveMember={vi.fn()} onSetYear={vi.fn()} onSetMonth={vi.fn()} layoutWidgets={[]} onPinWidget={vi.fn()} />);
    const page = figures();
    card();
    expect(figures()).toEqual(page);
    expect(page.rows).toEqual(["Alex", "Sam", "Pat", "Shared"]);
    expect(page.month.slice(1)).toEqual([["Alex", "$2,000.00", "$80.00"], ["Sam", "$0.00", "$0.00"], ["Pat", "$0.00", "$45.50"], ["Shared", "$0.00", "$10.00"]]);
    expect(page.notes.length).toBeGreaterThan(0);
    expect(container.textContent).toContain("November 2026");
    expect(container.querySelector(".card-head .reports-section-title")!.textContent).toBe("Spending by person");
  });

  it("does not read the member budget figures: they neither add people nor change the card", () => {
    card();
    const without = container.textContent;
    card({ household: household({ failed: true }) });
    expect(container.textContent).toBe(without);
    // Budget figures only ever name family members.
    card({ household: household({ memberActuals: [{ category: "Food", budget_group: "flexible", budgeted: "100", actual: "7", member_id: 1, member_name: "Alex" }] as MemberBudgetActual[] }) });
    expect(container.textContent).toBe(without);
  });

  it("shows only Shared with no family members, and the page's sentence with no spending", () => {
    card({ familyMembers: [], transactions: [], accounts: [], assets: [] });
    expect(container.textContent).toContain("No spending this month.");
    expect(texts(container, "[data-month-by-person] tbody td:first-child")).toEqual(["Shared"]);
  });

  it("still says something before the household month is known", () => {
    card({ household: undefined, transactions: [] });
    expect(container.textContent).toContain("No spending this month.");
  });

  it("opens the Household page", () => {
    expect(householdSpendingCard.id).toBe("household_spending");
    expect(householdSpendingCard.target(ctx())).toEqual({ page: "household" });
  });
});
