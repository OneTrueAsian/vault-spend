// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({
    data: read.value ? { key: "2026-06..2026-11", value: read.value } : null,
    state: { key: "2026-06..2026-11", loading: false, error: null },
    refresh: vi.fn(() => Promise.resolve()),
  }),
}));

import { CashFlowView } from "../../reports/CashFlowView";
import { sixMonths } from "./six_months";
import type { CardContext, CashFlowCardsData } from "./types";

const snapshot = (money = true): ReportSnapshot => ({
  fromYear: 2026, fromMonth: 6, toYear: 2026, toMonth: 11,
  cells: money ? [{ month: "2026-06", category: "Rent", amount: "1650.00" }, { month: "2026-11", category: "Rent", amount: "1650.00" }, { month: "2026-11", category: "Fuel", amount: "90.00" }] : [],
  flow: {
    months: [6, 7, 8, 9, 10, 11].map((m) => ({ year: 2026, month: m, month_label: String(m), income: money && m === 11 ? "2890.00" : "0.00", expense: "0.00" })),
    top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00",
  },
  daily: [],
} as unknown as ReportSnapshot);
const data = (over: Partial<CashFlowCardsData> = {}): CashFlowCardsData => ({
  range: 3, cashFlow: null, yoy: null, forecastDays: 30, forecastSaved: 30, forecast: null, month: { year: 2026, month: 11 },
  monthData: null, previousMonthSpending: [], sixMonths: null, debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, debtPlan: null, failed: {},
  ...over,
});
const ctx = (cashFlowCards?: CashFlowCardsData, over: Partial<CardContext> = {}): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, cashFlowCards,
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), ...over,
});

describe("six_months card (VS-119)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });
  const show = (node: ReactNode) => act(() => { root.render(node); });
  const card = (c: CardContext) => show(<div className="card">{sixMonths.render(c, "summary")}</div>);
  const texts = (selector: string, scope: ParentNode = container) => [...scope.querySelectorAll(selector)].map((el) => el.textContent);
  const read6 = (scope: ParentNode) => ({
    sub: texts(".cashflow-six-months-sub", scope), labels: texts(".stacked-rows-label", scope), totals: texts(".stacked-rows-total", scope),
    legend: texts(".stacked-rows-legend li", scope), table: texts("table tr", scope),
  });
  beforeEach(() => { read.value = null; });

  it("draws the months with the page's caption, naming the unfinished month", () => {
    card(ctx(data({ sixMonths: snapshot() })));
    expect(container.textContent).toContain("Six months at a glance");
    expect(container.textContent).toContain("Each row is a month's spending; the tick is what came in. November isn't over yet.");
    expect(texts(".stacked-rows-label")).toEqual(["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]);
    expect(texts(".stacked-rows-total")[5]).toBe("$1,740.00");
    expect(container.textContent).toContain("Show values");
  });

  it("says so when there is nothing in the last six months", () => {
    card(ctx(data({ sixMonths: snapshot(false) })));
    expect(container.textContent).toContain("No income or spending in the last six months yet.");
    expect(container.querySelector(".stacked-rows")).toBeNull();
  });

  it("says Loading before the figures arrive, with or without the Cash Flow data", () => {
    for (const c of [ctx(), ctx(data())]) {
      card(c);
      expect(container.textContent).toContain("Loading…");
      expect(container.querySelector(".stacked-rows")).toBeNull();
    }
  });

  it("says the load failed, even when an older report is still held", () => {
    for (const held of [null, snapshot()]) {
      card(ctx(data({ sixMonths: held, failed: { sixMonths: true } })));
      expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
      expect(container.querySelector(".stacked-rows")).toBeNull();
    }
  });

  it("uses the context's amount formatter", () => {
    card(ctx(data({ sixMonths: snapshot() }), { formatAmount: () => "•••" }));
    expect(new Set(texts(".stacked-rows-total"))).toEqual(new Set(["•••"]));
  });

  it("opens the Month by month tab", () => {
    expect(sixMonths.id).toBe("six_months");
    expect(sixMonths.target(ctx())).toEqual({ page: "cashflow", tab: "by-month" });
  });

  it("shows the same rows, legend and figures as the Cash Flow page for the same data", () => {
    read.value = snapshot();
    show(<CashFlowView {...({
      cashFlow: { months: [], top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00" },
      range: 3, compareLastYear: false, yoyCashFlow: null, topCategoriesData: null, topCategoriesMonth: { year: 2026, month: 11 },
      previousMonthCategorySpending: [], forecastData: null, forecastDays: 30, debt: { strategy: "snowball", extraPayment: "0", minimums: {} },
      accounts: [], layoutWidgets: [], initialTab: "forecast",
    } as unknown as ComponentProps<typeof CashFlowView>)} />);
    const page = read6(container.querySelector("[data-cashflow-six-months]")!);
    expect(page.totals).toHaveLength(6);
    card(ctx(data({ sixMonths: snapshot() })));
    expect(read6(container)).toEqual(page);
  });
});
