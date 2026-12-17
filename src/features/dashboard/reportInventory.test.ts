import { describe, expect, it } from "vitest";
import { WIDGET_CATALOG } from "../../shared/lib/dashboardLayout";
import { INVESTMENTS_TABS } from "../investments/InvestmentsView";
import { CASH_FLOW_TABS } from "../reports/CashFlowView";
import { REPORT_TABS } from "../reports/ReportsOverview";
import { REPORT_INVENTORY } from "./reportInventory";

const TAB_KEYS = [
  ...REPORT_TABS.map((t) => `reports:${t.id}`),
  ...CASH_FLOW_TABS.map((t) => `cashflow:${t.id}`),
  ...INVESTMENTS_TABS.map((t) => `investments:${t.id}`),
];

describe("report inventory (VS-117)", () => {
  it("has an entry for every report tab, and no entry for a tab that is gone", () => {
    expect(TAB_KEYS.filter((key) => !(key in REPORT_INVENTORY))).toEqual([]);
    expect(Object.keys(REPORT_INVENTORY).filter((key) => !TAB_KEYS.includes(key))).toEqual([]);
  });

  it("names the Reports cards, several for a tab that has several", () => {
    expect(REPORT_INVENTORY["reports:income"]).toEqual({ cards: ["income_summary", "income_flow"] });
    expect(REPORT_INVENTORY["reports:comparisons"]).toEqual({
      cards: ["comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt"],
    });
  });

  it("names the Cash Flow cards for each tab (VS-119)", () => {
    expect(Object.fromEntries(CASH_FLOW_TABS.map((t) => [t.id, REPORT_INVENTORY[`cashflow:${t.id}`]]))).toEqual({
      forecast: { cards: ["cash_forecast"] },
      "by-month": { cards: ["income_vs_expenses"] },
      "one-month": { cards: ["top_categories", "top_merchants"] },
      "last-year": { cards: ["cashflow_last_year"] },
      debt: { cards: ["debt_payoff"] },
    });
  });

  it("names the Investments cards for each tab (VS-120)", () => {
    expect(Object.fromEntries(INVESTMENTS_TABS.map((t) => [t.id, REPORT_INVENTORY[`investments:${t.id}`]]))).toEqual({
      holdings: { cards: ["portfolio_summary", "portfolio_history", "holdings"] },
      mix: { cards: ["allocation", "target_allocation"] },
      growth: { cards: ["goal_projection"] },
      "money-in": { cards: ["money_put_in"] },
    });
  });

  it("names only cards that exist", () => {
    const cards = Object.values(REPORT_INVENTORY).flatMap((entry) => ("cards" in entry ? entry.cards : "card" in entry ? [entry.card] : []));
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.filter((card) => !WIDGET_CATALOG.some((w) => w.id === card))).toEqual([]);
  });
});
