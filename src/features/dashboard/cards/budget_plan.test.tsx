// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { ReportBudgetLine } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "get_current_generation" ? 1 : null)) }));

import { BudgetView } from "../../budgets/BudgetView";
import { budgetPlanCard } from "./budget_plan";
import type { CardContext } from "./types";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";

const line = (category: string, budgeted: string, actual: string, over: Partial<ReportBudgetLine> = {}): ReportBudgetLine => ({
  category, budget_group: "flexible", budgeted, actual, cap_enabled: false, rollover: "0", rollover_enabled: false, ...over,
});
// Eleven spending categories (one over, one with rollover) and an income line.
const LINES: ReportBudgetLine[] = [
  line("Paycheck", "5200.00", "5000.00", { budget_group: "income" }),
  line("Rent", "1600.00", "1600.00", { budget_group: "fixed" }),
  line("Groceries", "400.00", "450.00", { rollover: "25.00", rollover_enabled: true }),
  line("Insurance", "120.00", "90.00", { budget_group: "nonmonthly" }),
  ...Array.from({ length: 8 }, (_, i) => line(`Extra ${i}`, `${80 - i}.00`, "10.00")),
];

const ctx = (lines?: ReportBudgetLine[]): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, budget: lines && { monthLabel: "November 2026", lines },
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
});
const pageProps = (budgetActuals: ReportBudgetLine[]) => ({
  categories: [], budgetActuals, budgetTotals: { income: "5000.00", expense: "2230.00" }, budgetAlerts: [], monthLabel: "November 2026", year: 2026, month: 11,
  envelopeCapsEnabled: true, rolloverEnabled: true, amountsHidden: false, layoutWidgets: [], onFetchTrend: vi.fn(async () => []),
}) as unknown as ComponentProps<typeof BudgetView>;

describe("budget_plan card (VS-121)", () => {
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
  const show = async (node: ReactNode) => { await act(async () => { root.render(node); }); };
  const card = (lines: ReportBudgetLine[] | undefined, detail: CardDetail = "summary") => show(<div className="card">{budgetPlanCard.render(ctx(lines), detail)}</div>);
  const text = (selector: string) => container.querySelector(selector)?.textContent ?? null;
  const bars = () => [...container.querySelectorAll(".category-bars tbody tr")].map((r) => r.textContent);

  it("shows the same total, bars and 'more' note as the Budget page", async () => {
    await show(<BudgetView {...pageProps(LINES)} />);
    const page = { total: text("[data-plan-total]"), bars: bars(), more: text("[data-plan-more]") };
    expect(page.total).toBe("$2,220.00 of $2,757.00 planned, $537.00 left");
    expect(page.bars).toHaveLength(8);
    expect(page.bars[0]).toContain("$25.00 over");
    await card(LINES);
    expect({ total: text("[data-plan-total]"), bars: bars(), more: text("[data-plan-more]") }).toEqual(page);
    expect(container.textContent).toContain("Spending against the plan");
    expect(container.textContent).toContain("November 2026");
    expect(text("[data-budget-income-line]")).toBeNull();
  });

  it("says how much over the plan the total is", async () => {
    await card([line("Rent", "100.00", "175.50")]);
    expect(text("[data-plan-total]")).toBe("$175.50 of $100.00 planned, $75.50 over");
    expect(text("[data-plan-total] .report-over-budget")).toBe("$75.50 over");
  });

  it("shows every category and the page's income line at Full detail", async () => {
    await show(<BudgetView {...pageProps(LINES)} />);
    const income = text("[data-budget-income-line]");
    expect(income).toContain("Income so far is $5,000.00 of $5,200.00 planned.");
    await card(LINES, "full");
    expect(bars()).toHaveLength(11);
    expect(text("[data-plan-more]")).toBeNull();
    expect(text("[data-budget-income-line]")).toBe(income);
  });

  it("colours the allocation sentence by its status, as the page does", async () => {
    const income = line("Paycheck", "1000.00", "900.00", { budget_group: "income" });
    for (const [planned, status] of [["1500.00", "over"], ["1000.00", "balanced"]]) {
      await card([income, line("Rent", planned, "0.00")], "full");
      const sentence = container.querySelector("[data-budget-income-line] [data-allocation]")!;
      expect(sentence.getAttribute("data-allocation")).toBe(status);
      expect(sentence.className).toBe(`budget-allocation-${status}`);
    }
  });

  it("says when there are no budget lines", async () => {
    for (const lines of [undefined, []]) {
      await card(lines, "full");
      expect(container.textContent).toContain("No budget lines yet.");
      expect(container.querySelector("table")).toBeNull();
    }
  });

  it("says nothing is planned for spending when there is only income, and keeps the income line at Full detail", async () => {
    await card([LINES[0]], "full");
    expect(container.textContent).toContain("Nothing is planned for spending in November 2026 yet.");
    expect(text("[data-plan-total]")).toBeNull();
    expect(text("[data-budget-income-line]")).toContain("Income so far is $5,000.00");
  });

  it("opens the Budget page", () => {
    expect(budgetPlanCard.id).toBe("budget_plan");
    expect(budgetPlanCard.target(ctx())).toEqual({ page: "budget" });
  });
});
