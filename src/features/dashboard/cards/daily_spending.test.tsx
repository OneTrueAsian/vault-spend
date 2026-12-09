// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { monthKeys, presetRange, type RangePreset } from "../../../shared/lib/reportRange";
import { formatAmount, formatDisplayDate } from "../../../shared/lib/format";
import { buildHeatmapWeeks } from "../../../shared/ui/heatmap";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { dailySpending } from "./daily_spending";
import type { CardContext } from "./types";

const DAILY: [string, string][] = [["2026-11-02", "1200.00"], ["2026-11-05", "300.00"], ["2026-11-09", "300.00"], ["2026-11-12", "0.00"]];

function snapshot(preset: RangePreset, daily = DAILY): ReportSnapshot {
  const { from, to } = presetRange(preset, new Date());
  const months = monthKeys(from, to);
  return {
    fromYear: from.year, fromMonth: from.month, toYear: to.year, toMonth: to.month,
    cells: [],
    flow: { months: months.map((m) => ({ year: Number(m.slice(0, 4)), month: Number(m.slice(5)), month_label: m, income: "0.00", expense: "0.00" })), top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00" },
    daily: daily.map(([date, amount]) => ({ date, amount })),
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

describe("daily_spending card (VS-118)", () => {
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
  const card = (c: CardContext, detail: "summary" | "full" = "summary") => show(<div className="card">{dailySpending.render(c, detail)}</div>);
  const figure = (name: string) => container.querySelector(`[data-daily-${name}]`)?.textContent;

  it("names the report and the saved range, and shows the total, busiest day and days with spending", () => {
    card(ctx());
    expect(container.textContent).toContain("Daily spending");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(figure("total")).toBe("$1,800.00");
    expect(figure("busiest-amount")).toBe("$1,200.00");
    expect(figure("busiest-date")).toBe(formatDisplayDate("2026-11-02"));
    expect(figure("days")).toBe("3");
    expect(container.querySelector("[data-daily-grid]")).toBeNull();
  });

  it("names the earliest day when two days spent the same", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", [["2026-11-09", "100.00"], ["2026-11-04", "100.00"]]) }));
    expect(figure("busiest-date")).toBe(formatDisplayDate("2026-11-04"));
    expect(figure("days")).toBe("2");
  });

  it("handles a single day", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", [["2026-11-03", "42.50"]]) }));
    expect(figure("total")).toBe("$42.50");
    expect(figure("busiest-amount")).toBe("$42.50");
    expect(figure("days")).toBe("1");
  });

  it("does not count days after today", () => {
    card(ctx({ reportSnapshot: snapshot("last_6", [["2026-11-16", "10.00"], ["2026-11-20", "999.00"]]) }));
    expect(figure("total")).toBe("$10.00");
    expect(figure("days")).toBe("1");
  });

  it("says so while loading, when the load failed, and when there is no spending", () => {
    card(ctx({ reportSnapshot: null, reportSnapshotLoading: true }));
    expect(container.textContent).toContain("Loading…");
    card(ctx({ reportSnapshot: null, reportSnapshotFailed: true }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
    card(ctx({ reportSnapshot: snapshot("last_6", [["2026-11-05", "0.00"]]) }));
    expect(container.textContent).toContain("No spending in this range.");
    card(ctx({ reportSnapshot: snapshot("last_6", []) }), "full");
    expect(container.textContent).toContain("No spending in this range.");
    expect(container.querySelector("[data-daily-grid]")).toBeNull();
  });

  it("uses the context's amount formatter, as real text", () => {
    card(ctx({ formatAmount: () => "•••" }), "full");
    expect(figure("total")).toBe("•••");
    expect(container.querySelector("[data-daily-grid] [data-heatmap-day='2026-11-02']")?.getAttribute("title")).toBe(`${formatDisplayDate("2026-11-02")}: •••`);
  });

  it("draws the calendar grid in Full detail from the same weeks the page builds, in a labelled scroll region", () => {
    card(ctx(), "full");
    const weeks = buildHeatmapWeeks(DAILY.map(([date, a]) => ({ date, amount: parseFloat(a) })), "2026-06-01", "2026-11-16");
    const grid = container.querySelector("[data-daily-grid]")!;
    expect(grid.closest("[role='region']")?.getAttribute("aria-label")).toBe("Daily spending, in full");
    expect(grid.closest("[role='region']")?.getAttribute("tabindex")).toBe("0");
    expect(grid.querySelectorAll(".heatmap-week-col")).toHaveLength(weeks.length);
    const days = [...grid.querySelectorAll("[data-heatmap-day]")].map((c) => c.getAttribute("data-heatmap-day"));
    expect(days).toEqual(weeks.flat().filter((d) => d.inRange).map((d) => d.date));
    expect(days[days.length - 1]).toBe("2026-11-16");
    const cell = grid.querySelector("[data-heatmap-day='2026-11-05']")!;
    expect(cell.getAttribute("aria-label")).toBe(formatDisplayDate("2026-11-05"));
    expect(cell.getAttribute("title")).toBe(`${formatDisplayDate("2026-11-05")}: $300.00`);
    expect(container.querySelector("[data-daily-grid]")!.closest(".table-scroll")).not.toBeNull();
  });

  it("gives the grid a text equivalent: one row per day with spending, with the amounts masked by the formatter", () => {
    card(ctx(), "full");
    const rows = [...container.querySelectorAll("table tbody tr")].map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      [formatDisplayDate("2026-11-02"), "$1,200.00"],
      [formatDisplayDate("2026-11-05"), "$300.00"],
      [formatDisplayDate("2026-11-09"), "$300.00"],
    ]);
    expect(container.querySelector("table caption")?.textContent).toBe("Daily spending totals");
    card(ctx({ formatAmount: () => "•••" }), "full");
    expect([...container.querySelectorAll("table tbody tr td:last-child")].map((td) => td.textContent)).toEqual(["•••", "•••", "•••"]);
  });

  it("opens scrolled to the newest weeks", () => {
    const spy = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    try {
      card(ctx(), "full");
      expect(container.querySelector<HTMLElement>("[data-daily-grid]")!.closest<HTMLElement>(".table-scroll")!.scrollLeft).toBe(900);
    } finally { spy.mockRestore(); }
  });

  it("has the same days and colours as the Reports page for the same snapshot", () => {
    const snap = snapshot("last_6");
    read.value = { key: `${snap.flow.months[0].month_label}..${snap.flow.months[snap.flow.months.length - 1].month_label}`, value: snap };
    show(
      <ReportsOverview accounts={[]} transactions={[]} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    act(() => [...container.querySelectorAll<HTMLButtonElement>("[role='tab']")].find((t) => t.textContent === "Daily spending")!.click());
    const read2 = (scope: string) => [...container.querySelectorAll<HTMLElement>(`${scope} [data-heatmap-day]`)].map((c) => [c.dataset.heatmapDay, c.style.background]);
    const page = read2("[data-report-heatmap]");
    expect(page.length).toBeGreaterThan(100);
    card(ctx(), "full");
    expect(read2("[data-daily-grid]")).toEqual(page);
  });

  it("opens the Daily spending tab of the Reports page on the saved range", () => {
    expect(dailySpending.id).toBe("daily_spending");
    expect(dailySpending.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "daily", preset: "last_12" });
  });
});
