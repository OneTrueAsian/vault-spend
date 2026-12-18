// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { Account, Asset, Transaction } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ value: null as unknown, state: null as unknown, refresh: null as unknown as ReturnType<typeof vi.fn> }));
vi.mock("../../../shared/hooks/useFinancialRead", () => ({
  useFinancialRead: () => ({ data: read.value, state: read.state, refresh: read.refresh }),
}));

import { ReportsOverview } from "../../reports/ReportsOverview";
import type { CardContext } from "./types";

function tx(over: Partial<Transaction> = {}): Transaction {
  return {
    id: 1, transfer_counterpart_id: null, date: "2026-10-05", description: "Test", amount: "-10.00", category: "Dining Out",
    category_source: "user", confidence: null, account_id: 1, account_name: "Everyday", applied_to_debt: null, principal_amount: null,
    split_count: 0, tags: [], member_id: null, member_name: null, notes: null, excluded_from_budget: false,
    ...over,
  };
}

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: [], familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}

function setup() {
  const s = {} as { container: HTMLDivElement; root: Root; show: (n: ReactNode) => void };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    read.refresh = vi.fn(() => Promise.resolve());
    read.value = null;
    s.container = document.createElement("div");
    document.body.append(s.container);
    s.root = createRoot(s.container);
    s.show = (n) => act(() => { s.root.render(n); });
  });
  afterEach(() => {
    act(() => s.root.unmount());
    s.container.remove();
    vi.useRealTimers();
  });
  return s;
}

function page(s: ReturnType<typeof setup>, members: { id: number; name: string }[], transactions: Transaction[], accounts: Account[] = [], assets: Asset[] = []) {
  // An empty snapshot for Jun ’26 – Nov ’26 so the page draws its sections; the people tab does not read it.
  const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
  read.value = { key: "2026-06..2026-11", value: { fromYear: 2026, fromMonth: 6, toYear: 2026, toMonth: 11, cells: [], daily: [], flow: { months: months.map((m) => ({ year: 2026, month: Number(m.slice(5)), month_label: m, income: "0.00", expense: "0.00" })), top_categories: [], top_merchants: [], total_income: "0.00", total_expense: "0.00" } } };
  s.show(
    <ReportsOverview accounts={accounts} transactions={transactions} assets={assets} familyMembers={members} onExportCsv={vi.fn()} onPrint={vi.fn()} onOpenBudget={vi.fn()}
      layoutWidgets={[]} onPinWidget={vi.fn()} initialTab="people" preset="last_6" onSetPreset={vi.fn()} renderComparisons={() => null} />,
  );
}

import { spendingByTagCard } from "./spending_by_tag";

const SPEND = [
  tx({ id: 1, amount: "-100.00", tags: ["a"] }),
  tx({ id: 2, amount: "-90.00", tags: ["b"] }),
  tx({ id: 3, amount: "-80.00", tags: ["c"] }),
  tx({ id: 4, amount: "-70.00", tags: ["d"] }),
  tx({ id: 5, amount: "-60.00", tags: ["e"] }),
  tx({ id: 6, amount: "-50.00", tags: ["f", "g"] }),
  tx({ id: 7, amount: "-300.00", category: "Transfer", transfer_counterpart_id: 9, tags: ["move"] }),
  tx({ id: 8, amount: "-5.00", tags: [] }),
  tx({ id: 9, amount: "-5.00", date: "2026-03-01", tags: ["old"] }),
];

describe("spending_by_tag card (VS-118)", () => {
  const s = setup();
  const card = (c: CardContext, detail: "summary" | "full" = "summary") => s.show(<div className="card">{spendingByTagCard.render(c, detail)}</div>);
  const rows = () => [...s.container.querySelectorAll("[data-breakdown-row]")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

  it("shows the top 5 tags in Summary, with totals and shares, and every tag in Full detail", () => {
    card(ctx({ transactions: SPEND }));
    expect(s.container.textContent).toContain("Spending by tag");
    expect(s.container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    // The page's rules, unchanged: the transfer counts, and a two-tag transaction counts under each tag. Total 100+90+80+70+60+50+50+300 = 800.
    expect(rows()).toEqual([["move", "$300.00", "38%"], ["a", "$100.00", "13%"], ["b", "$90.00", "11%"], ["c", "$80.00", "10%"], ["d", "$70.00", "9%"]]);
    card(ctx({ transactions: SPEND }), "full");
    expect(rows().map((r) => r[0])).toEqual(["move", "a", "b", "c", "d", "e", "f", "g"]);
    expect(s.container.querySelector("[data-breakdown-row]")?.closest(".table-scroll")).not.toBeNull();
  });

  it("says so when no tag was used in the range", () => {
    card(ctx({ transactions: [tx({ tags: [] }), tx({ date: "2026-03-01", tags: ["old"] })] }));
    expect(s.container.textContent).toContain("No tags used in this range — add some from Transactions.");
    expect(rows()).toEqual([]);
  });

  it("uses the context's amount formatter", () => {
    card(ctx({ transactions: SPEND, formatAmount: () => "•••" }));
    expect(rows()[0]).toEqual(["move", "•••", "38%"]);
  });

  it("opens the Tags and people tab on the saved range", () => {
    expect(spendingByTagCard.id).toBe("spending_by_tag");
    expect(spendingByTagCard.target(ctx({ reportsPreset: "year_to_date" }))).toEqual({ page: "reports", tab: "people", preset: "year_to_date" });
  });

  it("shows the same rows as the Reports page for the same data (Full detail has all of them)", () => {
    page(s, [], SPEND);
    const onPage = [...s.container.querySelectorAll("[data-report-tags] [data-breakdown-row]")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(onPage).toHaveLength(8);
    card(ctx({ transactions: SPEND }), "full");
    expect(rows()).toEqual(onPage);
    card(ctx({ transactions: SPEND }));
    expect(rows()).toEqual(onPage.slice(0, 5));
  });
});
