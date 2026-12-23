// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { monthKeys, presetRange, yearlySummary, type RangePreset } from "../../../shared/lib/reportRange";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { yearByYear } from "./year_by_year";
import type { CardContext } from "./types";

/** `amounts` maps "YYYY-MM" to [income, expense]; every other month is 0. */
function snapshot(preset: RangePreset, amounts: Record<string, [string, string]>): ReportSnapshot {
  const { from, to } = presetRange(preset, new Date());
  const months = monthKeys(from, to);
  return {
    fromYear: from.year, fromMonth: from.month, toYear: to.year, toMonth: to.month, cells: [],
    flow: {
      months: months.map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)), month_label: m, income: amounts[m]?.[0] ?? "0.00", expense: amounts[m]?.[1] ?? "0.00" })),
      top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00",
    },
    daily: [],
  } as unknown as ReportSnapshot;
}

/** Last 12 months run Dec 2025 to Nov 2026: 2025 is one month, 2026 is 4,000 in and 3,000 out (25%). */
const TWO_YEARS = { "2025-12": ["1000.00", "1200.00"], "2026-01": ["3000.00", "2000.00"], "2026-11": ["1000.00", "1000.00"] } as Record<string, [string, string]>;

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: [], familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: snapshot("last_6", { "2026-06": ["3000.00", "1200.00"] }), reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

describe("year_by_year card (VS-118)", () => {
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
  const card = (c: CardContext, detail: "summary" | "full" = "summary") => show(<div className="card">{yearByYear.render(c, detail)}</div>);
  const pairs = (selector: string) => [...container.querySelectorAll(selector)].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
  const figure = (name: string) => container.querySelector(`[data-year-${name}]`)?.textContent;
  const twoYears = () => ctx({ reportsPreset: "last_12", reportSnapshot: snapshot("last_12", TWO_YEARS) });

  it("names the report and the saved range, and shows the only year's income, spending and savings rate", () => {
    card(ctx());
    expect(container.textContent).toContain("Year by year");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(figure("income")).toBe("$3,000.00");
    expect(figure("spending")).toBe("$1,200.00");
    expect(figure("rate")).toBe("60%");
    expect(container.querySelector("[data-year-label]")?.textContent).toContain("2026");
    expect(container.querySelector("[data-year-label]")?.textContent).toContain("Jun 1 – Nov 30");
  });

  it("shows only the latest year in Summary, from the shared yearlySummary, and every year in Full detail", () => {
    const c = twoYears();
    const years = yearlySummary(c.reportSnapshot!.flow.months as never);
    expect(years.map((y) => y.year)).toEqual([2025, 2026]);
    card(c, "summary");
    expect(figure("income")).toBe(formatAmount(years[1].income.toFixed(2)));
    expect(figure("spending")).toBe("$3,000.00");
    expect(figure("rate")).toBe("25%");
    expect(container.querySelector("[data-report-year]")).toBeNull();
    card(c, "full");
    expect(pairs("[data-report-year]")).toEqual([
      ["2025Dec 1 – Dec 31", "$1,000.00", "$1,200.00", "-$200.00", "-20%"],
      ["2026Jan 1 – Nov 30", "$4,000.00", "$3,000.00", "$1,000.00", "25%"],
    ]);
    expect(container.querySelector("[data-report-year]")?.closest(".table-scroll")).not.toBeNull();
  });

  it("says No income for a year without income", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", { "2026-06": ["0.00", "250.00"] }) }));
    expect(figure("rate")).toBe("No income");
    card(ctx({ reportSnapshot: snapshot("last_6", { "2026-06": ["0.00", "250.00"] }) }), "full");
    expect(pairs("[data-report-year]")[0][4]).toBe("No income");
  });

  it("says so while loading, when the load failed, and when there is nothing in the range", () => {
    card(ctx({ reportSnapshot: null, reportSnapshotLoading: true }));
    expect(container.textContent).toContain("Loading…");
    card(ctx({ reportSnapshot: null, reportSnapshotFailed: true }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
    card(ctx({ reportSnapshot: snapshot("last_6", {}) }), "full");
    expect(container.textContent).toContain("Nothing in this range.");
    expect(container.querySelector("[data-report-year]")).toBeNull();
    card(ctx({ reportSnapshot: snapshot("last_6", {}) }));
    expect(container.textContent).toContain("Nothing in this range.");
  });

  it("uses the context's amount formatter, as real text", () => {
    card(ctx({ formatAmount: () => "•••" }));
    expect(figure("income")).toBe("•••");
    card(ctx({ formatAmount: () => "•••" }), "full");
    expect(pairs("[data-report-year]")[0].slice(1, 4)).toEqual(["•••", "•••", "•••"]);
  });

  it("opens the Year by year tab of the Reports page on the saved range", () => {
    expect(yearByYear.id).toBe("year_by_year");
    expect(yearByYear.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "years", preset: "last_12" });
  });

  it("shows the same rows as the Reports page for the same snapshot", () => {
    const c = twoYears();
    const snap = c.reportSnapshot!;
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} initialTab="years" preset="last_12" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    const page = pairs("[data-report-year]");
    expect(page).toHaveLength(2);
    card(c, "full");
    expect(pairs("[data-report-year]")).toEqual(page);
  });
});
