// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { CashFlow, CategoryAmount } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: null, state: { loading: false, error: null }, refresh: vi.fn(() => Promise.resolve()) }),
}));

import { CashFlowView } from "../../reports/CashFlowView";
import { topCategoriesCard } from "./top_categories";
import type { CardContext, CashFlowCardsData } from "./types";

const FLOW: CashFlow = {
  months: [], top_merchants: [], total_income: "0", total_expense: "1810.00",
  top_categories: [{ category: "Rent", amount: "1500.00" }, { category: "Food", amount: "150.00" }, { category: "Fun", amount: "100.00" }, { category: "Fuel", amount: "60.00" }],
};
const PREVIOUS: CategoryAmount[] = [{ category: "Rent", amount: "1500.00" }, { category: "Food", amount: "100.00" }, { category: "Fun", amount: "200.00" }];

const data = (over: Partial<CashFlowCardsData> = {}): CashFlowCardsData => ({
  range: 3, cashFlow: null, yoy: null, forecastDays: 30, forecastSaved: 30, forecast: null, month: { year: 2026, month: 11 },
  monthData: FLOW, previousMonthSpending: PREVIOUS, sixMonths: null, debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, debtPlan: null, failed: {},
  ...over,
});
const ctx = (cashFlowCards?: CashFlowCardsData, over: Partial<CardContext> = {}): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, cashFlowCards,
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), ...over,
});
const pageProps = {
  cashFlow: { months: [], top_categories: [], top_merchants: [], total_income: "0", total_expense: "0" }, range: 3, compareLastYear: false, yoyCashFlow: null,
  topCategoriesData: FLOW, topCategoriesMonth: { year: 2026, month: 11 }, previousMonthCategorySpending: PREVIOUS, forecastData: null, forecastDays: 30,
  debt: { strategy: "snowball", extraPayment: "0", minimums: {} }, accounts: [], layoutWidgets: [], initialTab: "one-month",
} as unknown as ComponentProps<typeof CashFlowView>;

describe("top_categories card (VS-119)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{topCategoriesCard.render(c, "summary")}</div>);
  const headNote = () => container.querySelector(".card-head .account-col")?.textContent ?? null;
  const slices = () => [...container.querySelectorAll("svg circle")].map((c) => [c.getAttribute("stroke"), c.getAttribute("stroke-dasharray"), c.textContent]);
  const hole = () => container.querySelector(".donut-hole")?.textContent;

  it("shows the ring and each category's amount and change as text", () => {
    card(ctx(data()));
    expect(container.textContent).toContain("Top categories");
    expect(slices()).toHaveLength(4);
    expect([...container.querySelectorAll(".chart-legend-item")].map((el) => el.textContent)).toEqual(["Rent$1.5k– 0%", "Food$150▲ 50%", "Fun$100▼ 50%", "Fuel$60New"]);
    expect(hole()).toBe("$1.8kNovember");
    expect(headNote()).toBeNull();
  });

  it("has no click-through, and no amount in any attribute", () => {
    card(ctx(data()));
    expect(container.querySelector("button, [role='button'], [tabindex], [aria-label]")).toBeNull();
    for (const el of container.querySelectorAll("*")) {
      for (const name of el.getAttributeNames()) expect(el.getAttribute(name)).not.toMatch(/\$\s?\d/);
    }
  });

  it("names another month beside the heading and in the ring", () => {
    card(ctx(data({ month: { year: 2026, month: 9 } })));
    expect(headNote()).toBe("September 2026");
    expect(hole()).toBe("$1.8kSeptember");
  });

  it("says when there is no spending", () => {
    card(ctx(data({ monthData: { ...FLOW, top_categories: [] } })));
    expect(container.textContent).toContain("No spending yet.");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("says Loading before the figures arrive, with or without the Cash Flow data", () => {
    card(ctx());
    expect(container.textContent).toContain("Loading…");
    card(ctx(data({ monthData: null })));
    expect(container.textContent).toContain("Loading…");
    expect(container.textContent).not.toContain("No spending");
  });

  it("says the load failed, even when an older value is still held", () => {
    for (const monthData of [null, FLOW]) {
      card(ctx(data({ monthData, failed: { month: true } })));
      expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
      expect(container.textContent).not.toContain("Corner Shop");
      expect(container.textContent).not.toContain("Rent");
      expect(container.textContent).not.toContain("No spending");
    }
  });

  it("opens the Look at one month tab", () => {
    expect(topCategoriesCard.id).toBe("top_categories");
    expect(topCategoriesCard.target(ctx())).toEqual({ page: "cashflow", tab: "one-month" });
  });

  it("shows the same ring and legend as the Cash Flow page for the same data", () => {
    show(<CashFlowView {...pageProps} />);
    const scope = () => container.querySelector(".donut-with-legend")!;
    const rows = () => [...scope().querySelectorAll(".chart-legend-item")].map((el) => [el.textContent, el.querySelector(".category-trend")?.className]);
    const page = { rows: rows(), hole: hole(), slices: [...scope().querySelectorAll("svg circle")].map((c) => [c.getAttribute("stroke"), c.getAttribute("stroke-dasharray"), c.textContent]) };
    expect(page.rows).toHaveLength(4);
    card(ctx(data()));
    expect({ rows: rows(), hole: hole(), slices: slices() }).toEqual(page);
  });
});
