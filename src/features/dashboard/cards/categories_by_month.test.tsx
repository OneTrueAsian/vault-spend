// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { buildCategoryTable, monthKeys, presetRange, type RangePreset } from "../../../shared/lib/reportRange";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { categoriesByMonth } from "./categories_by_month";
import type { CardContext } from "./types";

/** Seven categories over the last two months of the range; totals 700, 600, 500, 400, 300, 200, 100 (2,800 in all). */
const CATEGORIES = ["Rent", "Groceries", "Fuel", "Dining", "Fun", "Gifts", "Pets"];

function snapshot(preset: RangePreset, empty = false): ReportSnapshot {
  const { from, to } = presetRange(preset, new Date());
  const months = monthKeys(from, to);
  const cells = empty ? [] : CATEGORIES.flatMap((category, i) => [
    { month: months[months.length - 2], category, amount: `${(7 - i) * 100 - 50}.00` },
    { month: months[months.length - 1], category, amount: "50.00" },
  ]);
  return {
    fromYear: from.year, fromMonth: from.month, toYear: to.year, toMonth: to.month,
    cells,
    flow: {
      months: months.map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)), month_label: m, income: "0.00", expense: "0.00" })),
      top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00",
    },
    daily: [],
  } as unknown as ReportSnapshot;
}

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: [], familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: snapshot("last_6"), reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

describe("categories_by_month card (VS-118)", () => {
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
  const card = (c: CardContext, detail: "summary" | "full" = "summary") => show(<div className="card">{categoriesByMonth.render(c, detail)}</div>);
  const cells = (selector: string) => [...container.querySelectorAll(selector)].map((tr) => [...tr.querySelectorAll("th, td")].map((td) => td.textContent));

  it("names the report and the saved range, and shows the top 5 categories with their totals and the grand total", () => {
    card(ctx());
    expect(container.textContent).toContain("Categories by month");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(cells("[data-card-category]")).toEqual([
      ["Rent", "$700.00"], ["Groceries", "$600.00"], ["Fuel", "$500.00"], ["Dining", "$400.00"], ["Fun", "$300.00"],
    ]);
    expect(container.querySelector("[data-card-grand-total]")?.textContent).toBe("$2,800.00");
    expect(container.querySelector("table[data-card-detail]")).toBeNull();
  });

  it("takes the figures from buildCategoryTable", () => {
    const snap = snapshot("last_6");
    const table = buildCategoryTable(snap.cells, snap.flow.months.map((m) => m.month_label));
    card(ctx({ reportSnapshot: snap }));
    expect(cells("[data-card-category]")).toEqual(table.rows.slice(0, 5).map((r) => [r.category, formatAmount(r.total.toFixed(2))]));
    expect(container.querySelector("[data-card-grand-total]")?.textContent).toBe(formatAmount(table.grandTotal.toFixed(2)));
  });

  it("shows every category by month in Full detail, as read-only text with the page's month headings", () => {
    card(ctx(), "full");
    const headings = cells("[data-card-detail] thead tr")[0];
    expect(headings).toEqual(["Category", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Total"]);
    const rows = cells("[data-card-detail] tbody tr");
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual(["Rent", "—", "—", "—", "—", "$650.00", "$50.00", "$700.00"]);
    expect(cells("[data-card-detail] tfoot tr")[0].slice(-1)).toEqual(["$2,800.00"]);
    expect(container.querySelector("[data-card-detail] tfoot td")?.textContent).toBe("Total");
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("[data-card-detail]")?.closest(".report-table-scroll")).not.toBeNull();
    expect(container.querySelector("[data-card-detail]")?.className).toContain("report-table");
  });

  it("follows the saved range", () => {
    card(ctx({ reportsPreset: "year_to_date", reportSnapshot: snapshot("year_to_date") }));
    expect(container.textContent).toContain("Year to date: Jan ’26 – Nov ’26");
  });

  it("says so while loading, when the load failed, and when there is no spending", () => {
    card(ctx({ reportSnapshot: null, reportSnapshotLoading: true }));
    expect(container.textContent).toContain("Loading…");
    card(ctx({ reportSnapshot: null, reportSnapshotFailed: true }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
    card(ctx({ reportSnapshot: snapshot("last_6", true) }), "full");
    expect(container.textContent).toContain("No spending in this range.");
    expect(container.querySelector("table")).toBeNull();
    card(ctx({ reportSnapshot: null }));
    expect(container.textContent).toContain("Loading…");
  });

  it("uses the context's amount formatter, as real text", () => {
    card(ctx({ formatAmount: () => "•••" }));
    expect(cells("[data-card-category]")[0]).toEqual(["Rent", "•••"]);
    expect(container.querySelector("[data-card-grand-total]")?.textContent).toBe("•••");
  });

  it("opens the Categories by month tab of the Reports page on the saved range", () => {
    expect(categoriesByMonth.id).toBe("categories_by_month");
    expect(categoriesByMonth.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "categories", preset: "last_12" });
  });

  it("shows the same figures as the Reports page for the same snapshot", () => {
    const snap = snapshot("last_6");
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} initialTab="categories" />,
    );
    const pageRows = cells("[data-report-table] tbody tr");
    const pageHead = cells("[data-report-table] thead tr");
    const pageFoot = cells("[data-report-table] tfoot tr");
    const pageTotal = container.querySelector("[data-grand-total]")!.textContent;
    expect(pageRows).toHaveLength(7);
    card(ctx({ reportSnapshot: snap }), "full");
    expect(cells("[data-card-detail] tbody tr")).toEqual(pageRows);
    expect(cells("[data-card-detail] thead tr")).toEqual(pageHead);
    expect(cells("[data-card-detail] tfoot tr")).toEqual(pageFoot);
    card(ctx({ reportSnapshot: snap }));
    expect(container.querySelector("[data-card-grand-total]")?.textContent).toBe(pageTotal);
    expect(cells("[data-card-category]")).toEqual(pageRows.slice(0, 5).map((r) => [r[0], r[r.length - 1]]));
  });
});
