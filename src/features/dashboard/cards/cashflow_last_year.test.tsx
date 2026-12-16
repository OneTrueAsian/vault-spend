// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { YoyCashFlow } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: null, state: { loading: false, error: null }, refresh: vi.fn(() => Promise.resolve()) }),
}));

import { CashFlowView } from "../../reports/CashFlowView";
import { cashflowLastYear } from "./cashflow_last_year";
import type { CardContext, CashFlowCardsData } from "./types";

const month = (year: number, month_label: string, income: string, expense: string) => ({ year, month: 9, month_label, income, expense });
/** Sep is negative this year; Oct has no month last year, so last year counts as 0. */
const YOY: YoyCashFlow = {
  current: [month(2026, "Sep", "1000.00", "1250.00"), month(2026, "Oct", "3000.00", "400.00")],
  prior_year: [month(2025, "Sep", "900.00", "100.00")],
};

const data = (over: Partial<CashFlowCardsData> = {}): CashFlowCardsData => ({
  range: 3, cashFlow: null, yoy: YOY, forecastDays: 30, forecastSaved: 30, forecast: null, month: { year: 2026, month: 11 },
  monthData: null, previousMonthSpending: [], sixMonths: null, debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, debtPlan: null, failed: {},
  ...over,
});
const ctx = (cashFlowCards?: CashFlowCardsData, over: Partial<CardContext> = {}): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, cashFlowCards,
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), ...over,
});

describe("cashflow_last_year card (VS-119)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{cashflowLastYear.render(c, "summary")}</div>);
  const rows = () => [...container.querySelectorAll(".sr-only tbody tr")].map((r) => r.textContent);
  const nets = () => [...container.querySelectorAll("table.ledger tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

  it("names the saved range and shows the paired bars and the legend, with no click hint", () => {
    card(ctx(data()));
    expect(container.textContent).toContain("Net cash flow — this year vs. last year");
    expect(container.textContent).toContain("Last 3 months");
    expect(rows()).toHaveLength(4);
    expect([...container.querySelectorAll(".chart-legend-item")].map((el) => el.textContent)).toEqual(["This year", "Last year"]);
    expect(container.textContent).not.toContain("Click a bar");
  });

  it("writes each month's signed net for both years as visible text, so a negative month is not read as positive", () => {
    card(ctx(data()));
    expect([...container.querySelectorAll("table.ledger th")].map((th) => th.textContent)).toEqual(["Month", "This year", "Last year"]);
    expect(nets()).toEqual([["Sep", "-$250.00", "$800.00"], ["Oct", "$2,600.00", "$0.00"]]);
    expect(container.querySelector("table.ledger")!.closest(".sr-only")).toBeNull();
    expect(container.querySelectorAll(".report-over-budget")).toHaveLength(1);
  });

  it("says so when there is nothing in the period", () => {
    card(ctx(data({ yoy: { current: [month(2026, "Sep", "0.00", "0.00")], prior_year: [] } })));
    expect(container.textContent).toContain("No income or spending in this period.");
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector("table")).toBeNull();
  });

  it("says Loading before the figures arrive, with or without the Cash Flow data", () => {
    card(ctx());
    expect(container.textContent).toContain("Loading…");
    card(ctx(data({ yoy: null })));
    expect(container.textContent).toContain("Loading…");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("says the load failed, even when an older value is still held", () => {
    for (const yoy of [null, YOY]) {
      card(ctx(data({ yoy, failed: { yoy: true } })));
      expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
      expect(container.querySelector("svg")).toBeNull();
    }
  });

  it("uses the context's amount formatter for the nets", () => {
    card(ctx(data(), { formatAmount: () => "•••" }));
    expect(nets()[0]).toEqual(["Sep", "•••", "•••"]);
  });

  it("opens the Compared with last year tab", () => {
    expect(cashflowLastYear.id).toBe("cashflow_last_year");
    expect(cashflowLastYear.target(ctx())).toEqual({ page: "cashflow", tab: "last-year" });
  });

  it("shows the same figures as the Cash Flow page for the same data", () => {
    const props = {
      cashFlow: { months: [], top_categories: [], top_merchants: [], total_income: "0", total_expense: "0" }, range: 3, compareLastYear: true,
      yoyCashFlow: YOY, topCategoriesData: null, topCategoriesMonth: { year: 2026, month: 11 }, previousMonthCategorySpending: [],
      forecastData: null, forecastDays: 30, debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, accounts: [], layoutWidgets: [], initialTab: "last-year",
    } as unknown as ComponentProps<typeof CashFlowView>;
    show(<CashFlowView {...props} />);
    const page = rows();
    expect(page).toEqual(["SepThis year-$250.00", "SepLast year$800.00", "OctThis year$2,600.00", "OctLast year$0.00"]);
    card(ctx(data()));
    expect(rows()).toEqual(page);
    expect(nets().flatMap(([m, now, before]) => [`${m}This year${now}`, `${m}Last year${before}`])).toEqual(page);
  });
});
