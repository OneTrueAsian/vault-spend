// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { monthKeys, presetRange, type RangePreset } from "../../../shared/lib/reportRange";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { incomeSummary } from "./income_summary";
import { STATS_GRID_STYLE } from "./statsGrid";
import type { CardContext } from "./types";

function snapshot(preset: RangePreset, income: string, expense: string): ReportSnapshot {
  const { from, to } = presetRange(preset, new Date());
  const months = monthKeys(from, to);
  return {
    fromYear: from.year, fromMonth: from.month, toYear: to.year, toMonth: to.month,
    cells: [],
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
    reportsPreset: "last_6", reportSnapshot: snapshot("last_6", "3000.00", "1200.00"), reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

describe("income_summary card (VS-118)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{incomeSummary.render(c, "summary")}</div>);
  const values = () => [...container.querySelectorAll(".stat-value")].map((el) => el.textContent);

  it("shows the four figures with the page's labels, and names the saved range", () => {
    card(ctx());
    expect(container.textContent).toContain("Income, spending and savings rate");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(values()).toEqual(["$3,000.00", "$1,200.00", "$1,800.00", "60%"]);
    for (const label of ["Income", "Spending", "Income minus spending", "Savings rate"]) expect(container.textContent).toContain(label);
  });

  it("keeps each amount on one line: the figures grid uses the shared wide-enough columns", () => {
    card(ctx());
    const grid = container.querySelector<HTMLElement>(".stats")!;
    expect(grid.classList.contains("card-stats")).toBe(true);
    expect(grid.style.gridTemplateColumns).toBe(STATS_GRID_STYLE.gridTemplateColumns);
    expect(grid.style.gridTemplateColumns).not.toContain("140px");
  });

  it("follows the saved range", () => {
    card(ctx({ reportsPreset: "year_to_date" }));
    expect(container.textContent).toContain("Year to date: Jan ’26 – Nov ’26");
  });

  it("keeps the page's still in progress note while the current month is in range, and drops it for last month", () => {
    card(ctx());
    expect(container.textContent).toContain("November is still in progress. Totals include entries dated through Nov 30.");
    card(ctx({ reportsPreset: "last_month" }));
    expect(container.textContent).not.toContain("still in progress");
  });

  it("shows a dash and the no-income note when there is no income, and marks a negative result", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", "0.00", "250.00") }));
    expect(values()).toEqual(["$0.00", "$250.00", "-$250.00", "—"]);
    expect(container.textContent).toContain("No income in this period");
    expect(container.querySelectorAll(".report-over-budget")).toHaveLength(1);
  });

  it("says so while loading, when the load failed, and when there is nothing in the period", () => {
    card(ctx({ reportSnapshot: null, reportSnapshotLoading: true }));
    expect(container.textContent).toContain("Loading…");
    expect(container.querySelector(".stat")).toBeNull();
    card(ctx({ reportSnapshot: null, reportSnapshotFailed: true }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
    card(ctx({ reportSnapshot: snapshot("last_6", "0.00", "0.00") }));
    expect(container.textContent).toContain("No income or spending in this period yet.");
    expect(container.querySelector(".stat")).toBeNull();
  });

  it("uses the context's amount formatter, as real text", () => {
    card(ctx({ formatAmount: () => "•••" }));
    expect(values().slice(0, 3)).toEqual(["•••", "•••", "•••"]);
  });

  it("opens the Income tab of the Reports page on the saved range", () => {
    expect(incomeSummary.id).toBe("income_summary");
    expect(incomeSummary.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "income", preset: "last_12" });
  });

  it("shows the same four figures as the Reports page for the same snapshot", () => {
    const snap = snapshot("last_6", "18000.00", "9000.00");
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    const page = ["income", "spending", "net", "rate"].map((k) => container.querySelector(`[data-summary-${k}]`)!.textContent);
    expect(page).toEqual(["$18,000.00", "$9,000.00", "$9,000.00", "50%"]);
    card(ctx({ reportSnapshot: snap }));
    expect(values()).toEqual(page);
  });
});
