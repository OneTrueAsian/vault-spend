// VS-118: the pure helpers behind "Open full report" from a Dashboard card and the way back.
import { describe, expect, it } from "vitest";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import { cashFlowNeeds, comparisonsNeeded, householdNeeds, investmentFocusAccount, investmentNeeds, recurringInitialView, reportsInitialPreset, resetsBudgetMonth, snapshotNeeded, startTabsFor, tabForPage } from "./dashboardReturn";

describe("investmentNeeds (VS-120)", () => {
  it("asks for the money-put-in figures only for that card", () => {
    expect(investmentNeeds(["stat_net_worth", "money_put_in"])).toEqual({ moneyPutIn: true });
    const others: WidgetId[] = ["portfolio_summary", "portfolio_history", "holdings", "allocation", "target_allocation", "goal_projection", "investment:money_put_in"];
    expect(investmentNeeds(others)).toEqual({ moneyPutIn: false });
    expect(investmentNeeds([])).toEqual({ moneyPutIn: false });
  });
});

describe("householdNeeds (VS-121)", () => {
  it("asks for the member budget only for that card", () => {
    expect(householdNeeds(["stat_net_worth", "household_budget"])).toEqual({ memberBudget: true });
    expect(householdNeeds(["household_spending", "month_budget", "budget_plan"])).toEqual({ memberBudget: false });
    expect(householdNeeds([])).toEqual({ memberBudget: false });
  });
});

describe("cashFlowNeeds (VS-119)", () => {
  const none = { cashFlow: false, yoy: false, forecast: false, month: false, sixMonths: false, debtPlan: false };

  it.each([
    ["income_vs_expenses", "cashFlow"],
    ["cashflow_last_year", "yoy"],
    ["cash_forecast", "forecast"],
    ["top_categories", "month"],
    ["top_merchants", "month"],
    ["six_months", "sixMonths"],
    ["debt_payoff", "debtPlan"],
  ] as const)("%s needs only %s", (id, key) => {
    expect(cashFlowNeeds(["stat_net_worth", id])).toEqual({ ...none, [key]: true });
  });

  it("needs nothing for an empty layout or other cards", () => {
    expect(cashFlowNeeds([])).toEqual(none);
    expect(cashFlowNeeds(["stat_net_worth", "account:3", "income_summary", "comparison_debt"])).toEqual(none);
  });
});

describe("startTabsFor", () => {
  it("sets the Reports tab and leaves the other keys alone", () => {
    expect(startTabsFor({ page: "reports", tab: "categories" }, { cashflow: "forecast" })).toEqual({ cashflow: "forecast", reports: "categories" });
  });

  it("sets the Cash Flow tab", () => {
    expect(startTabsFor({ page: "cashflow", tab: "forecast" }, {})).toEqual({ cashflow: "forecast" });
  });

  it("sets the Investments tab", () => {
    expect(startTabsFor({ page: "investments", tab: "mix" }, {})).toEqual({ investments: "mix" });
  });

  it("sets the Recurring view", () => {
    expect(startTabsFor({ page: "recurring", tab: "audit" }, { reports: "income" })).toEqual({ reports: "income", recurring: "audit" });
  });

  it("returns the current tabs when the page has no tabs or the target names none", () => {
    const current = { reports: "income" as const };
    expect(startTabsFor({ page: "budget" }, current)).toBe(current);
    expect(startTabsFor({ page: "reports" }, current)).toBe(current);
    expect(startTabsFor({ page: "recurring" }, current)).toBe(current);
  });
});

describe("resetsBudgetMonth (VS-121)", () => {
  it.each([
    ["budget", true],
    ["household", true],
    ["reports", false],
    ["cashflow", false],
    ["investments", false],
    ["recurring", false],
    ["accounts", false],
    ["transactions", false],
    ["goals", false],
  ] as const)("%s: %s", (page, expected) => {
    expect(resetsBudgetMonth(page)).toBe(expected);
  });
});

describe("recurringInitialView (VS-121)", () => {
  it("gives the view only while the Dashboard return is to Recurring", () => {
    expect(recurringInitialView({ page: "recurring" }, "calendar")).toBe("calendar");
    expect(recurringInitialView(null, "calendar")).toBeUndefined();
    expect(recurringInitialView({ page: "budget" }, "calendar")).toBeUndefined();
  });
});

describe("tabForPage", () => {
  it("maps Transactions and Goals to their sidebar pages and keeps the rest", () => {
    expect(tabForPage("transactions")).toBe("ledger");
    expect(tabForPage("goals")).toBe("buckets");
    expect(tabForPage("reports")).toBe("reports");
    expect(tabForPage("household")).toBe("household");
  });
});

describe("reportsInitialPreset", () => {
  it("gives the card's range only while the Dashboard return is set", () => {
    expect(reportsInitialPreset({ page: "reports" }, "last_month")).toBe("last_month");
  });

  it("is undefined once the return is cleared, so a later visit to Reports uses the saved range", () => {
    // Open a card's report, change the range, click Transactions in the sidebar (clears the return), then Reports.
    expect(reportsInitialPreset(null, "last_month")).toBeUndefined();
  });

  it("is undefined when the opened page is not Reports or no range was given", () => {
    expect(reportsInitialPreset({ page: "cashflow" }, "last_month")).toBeUndefined();
    expect(reportsInitialPreset({ page: "reports" }, undefined)).toBeUndefined();
  });
});

describe("snapshotNeeded", () => {
  it.each(["income_summary", "income_flow", "categories_by_month", "daily_spending", "year_by_year"] as WidgetId[])("is true for %s", (id) => {
    expect(snapshotNeeded(["stat_net_worth", id])).toBe(true);
  });

  it("is false for an empty layout, old ids and cards that need no snapshot", () => {
    expect(snapshotNeeded([])).toBe(false);
    expect(snapshotNeeded(["stat_net_worth", "top_merchants", "account:3", "comparison_income", "spending_by_member"] as WidgetId[])).toBe(false);
  });
});

describe("comparisonsNeeded", () => {
  it.each(["comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt"] as WidgetId[])("is true for %s", (id) => {
    expect(comparisonsNeeded(["stat_net_worth", id])).toBe(true);
  });

  it("is false for an empty layout and for old or snapshot ids", () => {
    expect(comparisonsNeeded([])).toBe(false);
    expect(comparisonsNeeded(["stat_net_worth", "income_summary", "top_merchants"] as WidgetId[])).toBe(false);
  });
});

describe("investmentFocusAccount", () => {
  it("gives the account only while the Dashboard return is to Investments", () => {
    expect(investmentFocusAccount({ page: "investments", account: "Roth" })).toBe("Roth");
    expect(investmentFocusAccount({ page: "investments" })).toBeUndefined();
    expect(investmentFocusAccount({ page: "reports", account: "Roth" })).toBeUndefined();
    expect(investmentFocusAccount(null)).toBeUndefined();
  });
});
