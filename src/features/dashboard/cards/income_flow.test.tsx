// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildCategoryTable, monthKeys, presetRange, type RangePreset } from "../../../shared/lib/reportRange";
import { buildSankeyData } from "../../../shared/lib/sankey";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { incomeFlow } from "./income_flow";
import type { CardContext } from "./types";

/** Ten categories (500 down to 50, 2,750 in all) so the page's top 8 plus "Other" is exercised. */
const AMOUNTS: [string, string][] = [
  ["Rent", "500.00"], ["Groceries", "450.00"], ["Fuel", "400.00"], ["Dining", "350.00"], ["Fun", "300.00"],
  ["Gifts", "250.00"], ["Pets", "200.00"], ["Gym", "150.00"], ["Books", "100.00"], ["Tea", "50.00"],
];

/** `expense` is deliberately not the sum of the cells: the page's leftover is income minus the cells. */
function snapshot(preset: RangePreset, income: string, cells = AMOUNTS, expense = "999.00"): ReportSnapshot {
  const { from, to } = presetRange(preset, new Date());
  const months = monthKeys(from, to);
  return {
    fromYear: from.year, fromMonth: from.month, toYear: to.year, toMonth: to.month,
    cells: cells.map(([category, amount]) => ({ month: months[months.length - 1], category, amount })),
    flow: {
      months: months.map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)), month_label: m, income: "0.00", expense: "0.00" })),
      top_categories: [], top_merchants: [], total_income: income, total_expense: expense,
    },
    daily: [],
  } as unknown as ReportSnapshot;
}

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: [], familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: snapshot("last_6", "3000.00"), reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

describe("income_flow card (VS-118)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    read.refresh = vi.fn(() => Promise.resolve());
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
  const card = (c: CardContext, detail: "summary" | "full" = "summary") => show(<div className="card">{incomeFlow.render(c, detail)}</div>);
  const pairs = (selector: string) => [...container.querySelectorAll(selector)].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
  const figure = (name: string) => container.querySelector(`[data-flow-${name}]`)?.textContent;

  it("names the report and the saved range, and shows income, spending, left over and the top 3 categories", () => {
    card(ctx());
    expect(container.textContent).toContain("Where income went");
    expect(container.textContent).toContain("Spent on categories");
    expect(container.textContent).not.toContain("Spending");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(figure("income")).toBe("$3,000.00");
    expect(figure("spending")).toBe("$2,750.00");
    expect(figure("leftover-label")).toBe("Left over");
    expect(figure("leftover")).toBe("$250.00");
    expect(pairs("[data-flow-category]")).toEqual([["Rent", "$500.00"], ["Groceries", "$450.00"], ["Fuel", "$400.00"]]);
  });

  it("takes the figures from the shared functions, not from the flow's own expense total", () => {
    const snap = snapshot("last_6", "3000.00");
    const months = snap.flow.months.map((m) => m.month_label);
    const rows = buildCategoryTable(snap.cells, months).rows;
    const data = buildSankeyData(3000, rows.map((r) => ({ label: r.category, amount: r.total })));
    card(ctx({ reportSnapshot: snap }));
    expect(figure("spending")).toBe(formatAmount(data.totalSpending.toFixed(2)));
    expect(figure("leftover")).toBe(formatAmount(data.leftover.toFixed(2)));
    expect(pairs("[data-flow-category]")).toEqual(rows.slice(0, 3).map((r) => [r.category, formatAmount(r.total.toFixed(2))]));
    expect(container.textContent).not.toContain("999.00");
  });

  it("says Short by, with the amount missing, when spending is more than income", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", "2000.00") }));
    expect(figure("leftover-label")).toBe("Short by");
    expect(container.textContent).not.toContain("Left over");
    expect(figure("leftover")).toBe("$750.00");
  });

  it("shows only the top 3 in Summary and every flow, with Other, in Full detail", () => {
    card(ctx(), "summary");
    expect(container.querySelectorAll("[data-flow-category]")).toHaveLength(3);
    expect(container.querySelector("[data-flow-all]")).toBeNull();
    card(ctx(), "full");
    expect(pairs("[data-flow-all] tbody tr")).toEqual([
      ["Rent", "$500.00"], ["Groceries", "$450.00"], ["Fuel", "$400.00"], ["Dining", "$350.00"], ["Fun", "$300.00"],
      ["Gifts", "$250.00"], ["Pets", "$200.00"], ["Gym", "$150.00"], ["Other", "$150.00"],
    ]);
    expect(container.querySelector("[data-flow-all]")?.closest(".table-scroll")).not.toBeNull();
  });

  it("follows the saved range", () => {
    card(ctx({ reportsPreset: "year_to_date", reportSnapshot: snapshot("year_to_date", "3000.00") }));
    expect(container.textContent).toContain("Year to date: Jan ’26 – Nov ’26");
  });

  it("says so while loading, when the load failed, and when there is nothing in the range", () => {
    card(ctx({ reportSnapshot: null, reportSnapshotLoading: true }));
    expect(container.textContent).toContain("Loading…");
    card(ctx({ reportSnapshot: null, reportSnapshotFailed: true }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
    card(ctx({ reportSnapshot: snapshot("last_6", "0.00", []) }));
    expect(container.textContent).toContain("No income or spending in this range.");
    expect(container.querySelector("[data-flow-income]")).toBeNull();
    card(ctx({ reportSnapshot: null }));
    expect(container.textContent).toContain("Loading…");
  });

  it("uses the context's amount formatter, as real text", () => {
    card(ctx({ formatAmount: () => "•••" }), "full");
    expect(figure("income")).toBe("•••");
    expect(pairs("[data-flow-all] tbody tr")[0]).toEqual(["Rent", "•••"]);
  });

  it("opens the Where income went tab of the Reports page on the saved range", () => {
    expect(incomeFlow.id).toBe("income_flow");
    expect(incomeFlow.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "income", preset: "last_12" });
  });

  it("shows the same figures as the Reports page for the same snapshot", () => {
    const snap = snapshot("last_6", "3000.00");
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    const page = pairs("[data-report-sankey] tbody tr");
    expect(page[0]).toEqual(["Income", "$3,000.00"]);
    expect(page[page.length - 1]).toEqual(["Left over", "$250.00"]);
    card(ctx({ reportSnapshot: snap }), "full");
    expect(figure("income")).toBe(page[0][1]);
    expect(figure("leftover")).toBe(page[page.length - 1][1]);
    expect(pairs("[data-flow-all] tbody tr")).toEqual(page.slice(1, -1));
  });

  it("leaves out categories with nothing spent (net refunds) from the top 3, so Summary agrees with Full detail", () => {
    const refunds = snapshot("last_6", "3000.00", [["Rent", "500.00"], ["Refunds", "-80.00"]]);
    card(ctx({ reportSnapshot: refunds }));
    expect(pairs("[data-flow-category]")).toEqual([["Rent", "$500.00"]]);
    card(ctx({ reportSnapshot: refunds }), "full");
    expect(pairs("[data-flow-all] tbody tr")).toEqual([["Rent", "$500.00"]]);
  });

  it("shows the same Short by amount as the Reports page's Shortfall when spending is more than income", () => {
    const snap = snapshot("last_6", "2000.00");
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    const page = pairs("[data-report-sankey] tbody tr");
    const shortfall = page.find((r) => r[0] === "Shortfall");
    expect(shortfall).toEqual(["Shortfall", "$750.00"]);
    expect(page.find((r) => r[0] === "Total spending")).toEqual(["Total spending", "$2,750.00"]);
    card(ctx({ reportSnapshot: snap }), "full");
    expect(figure("leftover-label")).toBe("Short by");
    expect(figure("leftover")).toBe(shortfall![1]);
    expect(figure("spending")).toBe("$2,750.00");
  });
});
