// VS-118: the pure helpers behind "Open full report" from a Dashboard card and the way back.
import { describe, expect, it } from "vitest";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import { comparisonsNeeded, snapshotNeeded, startTabsFor, tabForPage } from "./dashboardReturn";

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

  it("returns the current tabs when the page has no tabs or the target names none", () => {
    const current = { reports: "income" as const };
    expect(startTabsFor({ page: "budget" }, current)).toBe(current);
    expect(startTabsFor({ page: "reports" }, current)).toBe(current);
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
