// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { monthKeys, presetRange } from "../../../shared/lib/reportRange";
import { savingsRateByMonth } from "../../reports/savingsRate";
import { formatAmount } from "../../../shared/lib/format";
import type { Transaction } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import { savingsRateTrend } from "./savings_rate_trend";
import type { CardContext } from "./types";

let nextId = 1;
const txn = (date: string, amount: string, category: string | null = null): Transaction =>
  ({ id: nextId++, date, description: "x", amount, category, account_id: 1, account_name: "Main", tags: [], transfer_counterpart_id: null }) as unknown as Transaction;

/** Jun: 60%. Jul: spending only, so no savings rate. Aug to Oct: nothing. Nov (this month, in progress): 75%. */
const TXNS = [
  txn("2026-06-03", "1000.00"), txn("2026-06-10", "-400.00", "Food"),
  txn("2026-07-05", "-50.00", "Food"),
  txn("2026-11-02", "1000.00"), txn("2026-11-09", "-250.00", "Food"), txn("2026-11-10", "-900.00", "Transfer"),
];

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: TXNS, familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

describe("savings_rate_trend card (VS-118)", () => {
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
  const card = (c: CardContext) => show(<div className="card">{savingsRateTrend.render(c, "summary")}</div>);
  const tableRows = () => [...container.querySelectorAll("table tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent));

  it("names the report and the saved range, and lists each month's rate as text", () => {
    card(ctx());
    expect(container.querySelector(".reports-section-title")?.textContent).toBe("Savings rate");
    expect(container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(tableRows()).toEqual([["Jun", "60%"], ["Jul", "No income"], ["Nov so far", "75%"]]);
  });

  it("takes the rates from savingsRateByMonth, ignoring transfers", () => {
    const { from, to } = presetRange("last_6", new Date());
    const points = savingsRateByMonth(TXNS, [], monthKeys(from, to), "2026-11");
    card(ctx());
    expect(tableRows()).toEqual(points.map((p) => [p.label, p.value === null ? "No income" : `${p.value.toFixed(0)}%`]));
  });

  it("says the current month is still in progress", () => {
    card(ctx());
    expect(container.textContent).toContain("November is still in progress.");
    card(ctx({ transactions: [TXNS[0], TXNS[1]] }));
    expect(container.textContent).not.toContain("so far");
  });

  it("says so when the range has no income or spending, with or without any transactions", () => {
    card(ctx({ transactions: [] }));
    expect(container.textContent).toContain("No income or spending in this range, so there is no savings rate to show.");
    card(ctx({ transactions: [txn("2025-01-05", "100.00")] }));
    expect(container.textContent).toContain("No income or spending in this range, so there is no savings rate to show.");
  });

  it("follows the saved range", () => {
    card(ctx({ reportsPreset: "year_to_date" }));
    expect(container.textContent).toContain("Year to date: Jan ’26 – Nov ’26");
  });

  it("opens the Savings rate tab of the Reports page on the saved range", () => {
    expect(savingsRateTrend.id).toBe("savings_rate_trend");
    expect(savingsRateTrend.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "savings", preset: "last_12" });
  });

  it("shows the same rates as the Reports page for the same transactions", () => {
    const { from, to } = presetRange("last_6", new Date());
    const months = monthKeys(from, to);
    // The page only draws its sections once the report snapshot has loaded; the savings section itself reads transactions.
    read.value = { key: `${months[0]}..${months[months.length - 1]}`, value: { cells: [], daily: [], flow: { months: [], top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00" } } };
    show(
      <ReportsOverview accounts={[]} transactions={TXNS} assets={[]} familyMembers={[]} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
        layoutWidgets={[]} onPinWidget={vi.fn()} initialTab="savings" preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
    );
    const page = container.querySelector("[data-report-savings]")!;
    const pageRows = [...page.querySelectorAll("table tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent));
    const pageNote = [...page.querySelectorAll("p")].map((p) => p.textContent).find((t) => t?.includes("still in progress"));
    expect(pageRows).toHaveLength(3);
    card(ctx());
    expect(tableRows()).toEqual(pageRows);
    expect(container.textContent).toContain(pageNote);
  });
});
