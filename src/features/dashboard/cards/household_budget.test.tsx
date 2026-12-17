// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { FamilyMember, MemberBudgetActual } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { formatAmount } from "../../../shared/lib/format";
import { HouseholdView } from "../../household/HouseholdView";
import { householdBudgetCard } from "./household_budget";
import type { CardContext } from "./types";

const members = [{ id: 1, name: "Alex" }, { id: 2, name: "Sam" }] as FamilyMember[];
const actual = (category: string, member_id: number | null, amount: string, budget_group = "flexible") =>
  ({ category, budget_group, budgeted: "100.00", actual: amount, member_id, member_name: member_id === 1 ? "Alex" : member_id === 2 ? "Sam" : null }) as MemberBudgetActual;
const actuals = [actual("Food", 1, "25.00"), actual("Food", null, "150.00"), actual("Pay", 1, "900.00", "income"), actual("Fuel", 2, "-4.00")];
const household = (over: Partial<NonNullable<CardContext["household"]>> = {}) => ({ monthLabel: "November 2026", year: 2026, month: 11, memberActuals: actuals, failed: false, ...over });
const ctx = (over: Partial<CardContext> = {}): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: members, reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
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
const card = (over: Partial<CardContext> = {}) => show(<div className="card">{householdBudgetCard.render(ctx(over), "summary")}</div>);
const table = () => [...container.querySelectorAll("[data-budget-by-person] tr")].map((tr) => [...tr.querySelectorAll("th, td")].map((c) => c.textContent));
const bars = () => [...container.querySelectorAll<HTMLElement>(".household-person-bar > span")].map((e) => e.style.width);

describe("Budget by person card", () => {
  it("shows the page's table, bars included", () => {
    show(<HouseholdView transactions={[]} accounts={[]} assets={[]} familyMembers={members} memberBudgetActuals={actuals}
      monthLabel="November 2026" year={2026} month={11} onPrevMonth={vi.fn()} onNextMonth={vi.fn()} onManageMembers={vi.fn()} onRenameMember={vi.fn()}
      onRemoveMember={vi.fn()} onSetYear={vi.fn()} onSetMonth={vi.fn()} layoutWidgets={[]} onPinWidget={vi.fn()} />);
    const page = [table(), bars()];
    card();
    expect([table(), bars()]).toEqual(page);
    expect(table()[0]).toEqual(["Category", "Planned", "Alex", "Sam", "Shared"]);
    expect(table().slice(1).map((r) => r[0])).toEqual(["Food", "Fuel"]);
    expect(container.textContent).toContain("Budget by person, November 2026");
    const region = container.querySelector<HTMLElement>(".household-table-scroll")!;
    expect([region.getAttribute("role"), region.tabIndex, region.getAttribute("aria-label")]).toEqual(["region", 0, "Budget by person"]);
  });

  it("has only the Shared column with no family members", () => {
    card({ familyMembers: [], household: household({ memberActuals: [actual("Food", null, "3.00")] }) });
    expect(table()[0]).toEqual(["Category", "Planned", "Shared"]);
  });

  it("says when the month could not be read, even with older figures still held", () => {
    for (const memberActuals of [null, actuals]) {
      card({ household: household({ memberActuals, failed: true }) });
      expect(container.textContent).toContain("Couldn't read this month's budget.");
      expect(table()).toEqual([]);
    }
  });

  it("says Loading while the month is being read", () => {
    card({ household: household({ memberActuals: null }) });
    expect(container.textContent).toContain("Loading…");
  });

  it("says when nothing has been spent against the budget, or no month is known", () => {
    for (const over of [{ household: household({ memberActuals: [actual("Pay", 1, "9.00", "income")] }) }, { household: undefined }]) {
      card(over);
      expect(container.textContent).toContain("No budgeted spending yet this month.");
      expect(container.textContent).not.toContain("Loading…");
    }
  });

  it("opens the Household page", () => {
    expect(householdBudgetCard.id).toBe("household_budget");
    expect(householdBudgetCard.target(ctx())).toEqual({ page: "household" });
  });
});
