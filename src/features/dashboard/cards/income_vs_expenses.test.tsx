// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { CashFlow } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: null, state: { loading: false, error: null }, refresh: vi.fn(() => Promise.resolve()) }),
}));

import { CashFlowView } from "../../reports/CashFlowView";
import { incomeVsExpensesCard } from "./income_vs_expenses";
import type { CardContext, CashFlowCardsData } from "./types";

const flow = (months: [string, string, string][], total_income: string, total_expense: string): CashFlow => ({
  months: months.map(([month_label, income, expense], i) => ({ year: 2026, month: 9 + i, month_label, income, expense })),
  top_categories: [], top_merchants: [], total_income, total_expense,
});
const FLOW = flow([["Sep", "1000.00", "1250.00"], ["Oct", "3000.00", "400.00"], ["Nov", "0.00", "0.00"]], "4000.00", "1650.00");

const data = (over: Partial<CashFlowCardsData> = {}): CashFlowCardsData => ({
  range: 3, cashFlow: FLOW, yoy: null, forecastDays: 30, forecastSaved: 30, forecast: null, month: { year: 2026, month: 11 },
  monthData: null, previousMonthSpending: [], sixMonths: null, debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, debtPlan: null, failed: {},
  ...over,
});
const ctx = (cashFlowCards?: CashFlowCardsData, over: Partial<CardContext> = {}): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, cashFlowCards,
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), ...over,
});

describe("income_vs_expenses card (VS-119)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const show = (node: ReactNode) => act(() => { root.render(node); });
  const card = (c: CardContext) => show(<div className="card">{incomeVsExpensesCard.render(c, "summary")}</div>);
  const rows = () => [...container.querySelectorAll(".sr-only tbody tr")].map((r) => r.textContent);
  const legend = () => [...container.querySelectorAll(".chart-legend-item")].map((el) => el.textContent);

  it("names the saved range and shows the bars and the legend, with no click hint", () => {
    card(ctx(data()));
    expect(container.textContent).toContain("Income vs. expenses");
    expect(container.textContent).toContain("Last 3 months");
    expect(rows()).toHaveLength(6);
    expect(legend()).toEqual(["Income · $4,000.00", "Expenses · $1,650.00", "Net $2,350.00 (59% savings rate)"]);
    expect(container.textContent).not.toContain("Click a bar");
    card(ctx(data({ range: 6 })));
    expect(container.textContent).toContain("Last 6 months");
  });

  it("shows a 0% savings rate and a negative net with no income, as the page does", () => {
    card(ctx(data({ cashFlow: flow([["Nov", "0.00", "250.00"]], "0.00", "250.00") })));
    expect(legend()[2]).toBe("Net -$250.00 (0% savings rate)");
  });

  it("says so when there is nothing in the period", () => {
    card(ctx(data({ cashFlow: flow([["Nov", "0.00", "0.00"]], "0.00", "0.00") })));
    expect(container.textContent).toContain("No income or spending in this period.");
    expect(container.querySelector("svg")).toBeNull();
    expect(legend()).toEqual([]);
  });

  it("says Loading before the figures arrive, with or without the Cash Flow data", () => {
    card(ctx());
    expect(container.textContent).toContain("Loading…");
    card(ctx(data({ cashFlow: null })));
    expect(container.textContent).toContain("Loading…");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("says the load failed, even when an older value is still held", () => {
    for (const cashFlow of [null, FLOW]) {
      card(ctx(data({ cashFlow, failed: { cashFlow: true } })));
      expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
      expect(container.querySelector("svg")).toBeNull();
    }
  });

  it("uses the context's amount formatter in the legend", () => {
    card(ctx(data(), { formatAmount: () => "•••" }));
    expect(legend().slice(0, 2)).toEqual(["Income · •••", "Expenses · •••"]);
  });

  it("opens the Month by month tab", () => {
    expect(incomeVsExpensesCard.id).toBe("income_vs_expenses");
    expect(incomeVsExpensesCard.target(ctx())).toEqual({ page: "cashflow", tab: "by-month" });
  });

  it("shows the same bars and legend as the Cash Flow page for the same data", () => {
    const props = {
      cashFlow: FLOW, range: 3, compareLastYear: false, yoyCashFlow: null, topCategoriesData: null, topCategoriesMonth: { year: 2026, month: 11 },
      previousMonthCategorySpending: [], forecastData: null, forecastDays: 30, debt: { strategy: "snowball", extraPayment: "0", minimums: {} },
      accounts: [], layoutWidgets: [], initialTab: "by-month",
    } as unknown as ComponentProps<typeof CashFlowView>;
    show(<CashFlowView {...props} />);
    const page = { rows: rows(), legend: legend() };
    expect(page.rows).toHaveLength(6);
    card(ctx(data()));
    expect({ rows: rows(), legend: legend() }).toEqual(page);
  });
});
