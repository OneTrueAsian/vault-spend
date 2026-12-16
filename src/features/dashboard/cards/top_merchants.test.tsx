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
import { topMerchantsCard } from "./top_merchants";
import type { CardContext, CashFlowCardsData } from "./types";

const merchants = Array.from({ length: 10 }, (_, i) => ({ description: i ? `Shop ${i}` : "Corner Shop", amount: `${(10 - i) * 20}.00` }));
const FLOW: CashFlow = { months: [], top_categories: [{ category: "Rent", amount: "1.00" }], top_merchants: merchants, total_income: "0", total_expense: "1100.00" };
const PREVIOUS: CategoryAmount[] = [];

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

describe("top_merchants card (VS-119)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{topMerchantsCard.render(c, "summary")}</div>);
  const headNote = () => container.querySelector(".card-head .account-col")?.textContent ?? null;
  const rows = () => [...container.querySelectorAll(".progress-track")].map((t) => [t.previousElementSibling?.textContent, (t.firstElementChild as HTMLElement).style.width]);

  it("lists up to eight merchants, each bar relative to the first", () => {
    card(ctx(data()));
    expect(container.textContent).toContain("Top merchants");
    expect(rows()).toHaveLength(8);
    expect(rows()[0]).toEqual(["Corner Shop$200.00", "100%"]);
    expect(rows()[7]).toEqual(["Shop 7$60.00", "30%"]);
    expect(headNote()).toBeNull();
  });

  it("uses the context's amount formatter", () => {
    card(ctx(data(), { formatAmount: () => "•••" }));
    expect(rows()[0][0]).toBe("Corner Shop•••");
  });

  it("names the month when there is no spending, and another month beside the heading", () => {
    const none = { ...FLOW, top_merchants: [] };
    card(ctx(data({ monthData: none })));
    expect(container.textContent).toContain("No spending yet this month.");
    expect(headNote()).toBeNull();
    card(ctx(data({ monthData: none, month: { year: 2026, month: 9 } })));
    expect(container.textContent).toContain("No spending in September 2026.");
    expect(container.textContent).not.toContain("this month");
    expect(headNote()).toBe("September 2026");
    card(ctx(data({ month: { year: 2026, month: 9 } })));
    expect(headNote()).toBe("September 2026");
    expect(container.textContent).toContain("Corner Shop");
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
    expect(topMerchantsCard.id).toBe("top_merchants");
    expect(topMerchantsCard.target(ctx())).toEqual({ page: "cashflow", tab: "one-month" });
  });

  it("shows the same rows and bars as the Cash Flow page for the same data", () => {
    const eight = { ...FLOW, top_merchants: merchants.slice(0, 8) };
    show(<CashFlowView {...pageProps} topCategoriesData={eight} />);
    const page = rows();
    expect(page).toHaveLength(8);
    card(ctx(data({ monthData: eight })));
    expect(rows()).toEqual(page);
  });
});
