// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { BillAwareForecast } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: null, state: { loading: false, error: null }, refresh: vi.fn(() => Promise.resolve()) }),
}));

import { CashFlowView } from "../../reports/CashFlowView";
import { forecastHorizons } from "../../reports/forecastChart";
import { cashForecast } from "./cash_forecast";
import type { CardContext, CashFlowCardsData } from "./types";

const forecast = (over: Partial<BillAwareForecast> = {}): BillAwareForecast => ({
  uses_recurring: true, start_balance: "1000.00", daily_baseline: "-12.00", enough_history: true,
  points: [{ date: "2026-11-16", balance: "1000.00" }, { date: "2026-11-17", balance: "-250.00" }, { date: "2026-11-18", balance: "500.00" }],
  events: [{ date: "2026-11-17", label: "Rent", amount: "-1250.00" }],
  ...over,
});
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

describe("cash_forecast card (VS-119)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{cashForecast.render(c, "summary")}</div>);
  const rows = (scope: ParentNode = container) => [...scope.querySelectorAll(".sr-only tbody tr")].map((r) => r.textContent);
  const text = (selector: string, scope: ParentNode = container) => scope.querySelector(selector)?.textContent;

  it("names the horizon and shows the line, the lowest balance and the page's hint, without Coming up", () => {
    card(ctx(data({ forecast: forecast() })));
    expect(container.textContent).toContain("Cash forecast");
    expect(container.textContent).toContain("Next 30 days");
    expect(rows()).toHaveLength(3);
    expect(text(".forecast-lowest")).toBe("Lowest balance: -$250.00 on Nov 17");
    expect(text(".chart-hint")).toContain("Every bill and paycheck on your Recurring list");
    expect(container.textContent).not.toContain("Coming up");
    expect(container.textContent).not.toContain("Rent");
  });

  it("uses the Forecast tab's names for the longer horizons, and plain days for any other length", () => {
    const year = forecastHorizons(new Date())[4].days;
    card(ctx(data({ forecast: forecast(), forecastDays: year, forecastSaved: year })));
    expect(container.textContent).toContain("Next 12 months");
    card(ctx(data({ forecast: forecast(), forecastDays: 45, forecastSaved: 45 })));
    expect(container.textContent).toContain("Next 45 days");
  });

  it("shows no lowest balance when nothing is on the Recurring list", () => {
    card(ctx(data({ forecast: forecast({ uses_recurring: false }) })));
    expect(container.querySelector(".forecast-lowest")).toBeNull();
    expect(text(".chart-hint")).toContain("smooth trend");
  });

  it("labels about 8 of a 12-month forecast's 366 days", () => {
    const points = Array.from({ length: 366 }, (_, i) => ({ date: new Date(Date.UTC(2026, 10, 16 + i)).toISOString().slice(0, 10), balance: "10.00" }));
    card(ctx(data({ forecast: forecast({ points }), forecastDays: 365 })));
    expect([...container.querySelectorAll("svg .axis-label")].filter((el) => /^[A-Z][a-z]{2} \d+$/.test(el.textContent ?? ""))).toHaveLength(8);
  });

  it("says Loading before the forecast arrives, with or without the Cash Flow data", () => {
    for (const c of [ctx(), ctx(data())]) {
      card(c);
      expect(container.textContent).toContain("Loading…");
      expect(container.querySelector("svg")).toBeNull();
    }
  });

  it("says the load failed, even when an older forecast is still held", () => {
    for (const held of [null, forecast()]) {
      card(ctx(data({ forecast: held, failed: { forecast: true } })));
      expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
      expect(container.querySelector("svg")).toBeNull();
    }
  });

  it("uses the context's amount formatter for the lowest balance", () => {
    card(ctx(data({ forecast: forecast() }), { formatAmount: () => "•••" }));
    expect(text(".forecast-lowest")).toContain("•••");
  });

  it("opens the Forecast tab", () => {
    expect(cashForecast.id).toBe("cash_forecast");
    expect(cashForecast.target(ctx())).toEqual({ page: "cashflow", tab: "forecast" });
  });

  it("shows the same line, lowest balance and hint as the Cash Flow page for the same data", () => {
    const value = forecast();
    const read = (scope: ParentNode) => ({ rows: rows(scope), low: text(".forecast-lowest", scope), hint: text(".chart-hint", scope) });
    show(<CashFlowView {...({
      cashFlow: { months: [], top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00" },
      range: 3, compareLastYear: false, yoyCashFlow: null, topCategoriesData: null, topCategoriesMonth: { year: 2026, month: 11 },
      previousMonthCategorySpending: [], forecastData: value, forecastDays: 30, debt: { strategy: "snowball", extraPayment: "0", minimums: {} },
      accounts: [], layoutWidgets: [], initialTab: "forecast",
    } as unknown as ComponentProps<typeof CashFlowView>)} />);
    const page = read(container.querySelector("#cashflow-panel-forecast")!);
    expect(page.rows).toHaveLength(3);
    card(ctx(data({ forecast: value })));
    expect(read(container)).toEqual(page);
  });
});
