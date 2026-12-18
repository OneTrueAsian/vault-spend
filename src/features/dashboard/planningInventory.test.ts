import { describe, expect, it } from "vitest";
import { WIDGET_CATALOG, type WidgetSource } from "../../shared/lib/dashboardLayout";

/** Report inventory rows for Budget, Recurring, Goals, Accounts, Transactions and Household (VS-121): row, card, page. */
const CARD_ROWS: [row: number, card: string, source: WidgetSource][] = [
  [26, "budget_plan", "Budget"],
  [27, "month_budget", "Budget"],
  [29, "recurring_totals", "Recurring"],
  [30, "upcoming_bills", "Recurring"],
  [31, "bill_calendar", "Recurring"],
  [32, "bill_audit", "Recurring"],
  [33, "goals_overview", "Goals"],
  [34, "stat_net_worth", "Dashboard"],
  [34, "stat_debt", "Dashboard"],
  [35, "own_and_owe", "Accounts"],
  [37, "property_valuables", "Accounts"],
  [40, "recent_transactions", "Transactions"],
  [42, "household_spending", "Household"],
  [43, "household_spending", "Household"],
  [44, "net_worth_by_member", "Reports"],
  [45, "household_budget", "Household"],
];

/** Rows that get no new card, and why. */
const COVERED_ROWS: Record<number, string> = {
  28: "Month-end review: To do offers it when it is due.",
  36: "Account balances by group: an account can be pinned on its own.",
  38: "One account's balance over the last year: covered by the pinned account.",
  39: "Accumulation & projection for one account: covered by money_put_in.",
  41: "Spending for a filter, category, tag or store: the pinned watch cards.",
  46: "Recent spending line beside each Flexible category: stays on Budget.",
};

describe("report inventory, the other pages (VS-121)", () => {
  it("accounts for every row from 26 to 46 once", () => {
    const listed = [...new Set([...CARD_ROWS.map(([row]) => row), ...Object.keys(COVERED_ROWS).map(Number)])].sort((a, b) => a - b);
    expect(listed).toEqual(Array.from({ length: 21 }, (_, i) => 26 + i));
    expect(CARD_ROWS.filter(([row]) => row in COVERED_ROWS)).toEqual([]);
  });

  it("has each row's card in the catalog, under its page", () => {
    for (const [row, card, source] of CARD_ROWS) {
      expect([row, card, WIDGET_CATALOG.find((w) => w.id === card)?.source]).toEqual([row, card, source]);
    }
  });
});
