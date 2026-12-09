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

import { spendingByMemberCard } from "./spending_by_member";

const MEMBERS = [{ id: 1, name: "Ana" }, { id: 2, name: "Ben" }];
const SPEND = [
  tx({ id: 1, amount: "-60.00", member_id: 1, member_name: "Ana" }),
  tx({ id: 2, amount: "-20.00", member_id: 1, member_name: "Ana", date: "2026-11-02" }),
  tx({ id: 3, amount: "-20.00", member_id: 2, member_name: "Ben" }),
  tx({ id: 4, amount: "-500.00" }),
  tx({ id: 5, amount: "-300.00", category: "Transfer", transfer_counterpart_id: 9, member_id: 2, member_name: "Ben" }),
  tx({ id: 6, amount: "-99.00", date: "2026-03-01", member_id: 2, member_name: "Ben" }),
  tx({ id: 7, amount: "40.00", member_id: 2, member_name: "Ben" }),
];

describe("spending_by_member card (VS-118)", () => {
  const s = setup();
  const card = (c: CardContext) => s.show(<div className="card">{spendingByMemberCard.render(c, "summary")}</div>);
  const rows = () => [...s.container.querySelectorAll("[data-breakdown-row]")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

  it("names the report and the saved range, and shows each person's total and share, biggest first", () => {
    card(ctx({ familyMembers: MEMBERS, transactions: SPEND }));
    expect(s.container.querySelector(".reports-section-title")?.textContent).toBe("Spending by person, over a period");
    expect(s.container.textContent).toContain("Last 6 months: Jun ’26 – Nov ’26");
    expect(rows()).toEqual([["Ana", "$80.00", "80%"], ["Ben", "$20.00", "20%"]]);
  });

  it("leaves out unowned spending, transfers, money in and months outside the range", () => {
    card(ctx({ familyMembers: MEMBERS, transactions: SPEND }));
    expect(s.container.textContent).not.toContain("500.00");
    expect(s.container.textContent).not.toContain("300.00");
    expect(s.container.textContent).not.toContain("99.00");
  });

  it("says so when there are no family members, and when nothing in the range is attributed", () => {
    card(ctx());
    expect(s.container.textContent).toContain("Add family members (Household) to see this.");
    card(ctx({ familyMembers: MEMBERS, transactions: [tx({ amount: "-5.00" })] }));
    expect(s.container.textContent).toContain("No spending attributed to a member in this range.");
    expect(rows()).toEqual([]);
  });

  it("uses the context's amount formatter and follows the saved range", () => {
    card(ctx({ familyMembers: MEMBERS, transactions: SPEND, formatAmount: () => "•••", reportsPreset: "last_month" }));
    expect(s.container.textContent).toContain("Last month: Oct ’26");
    expect(rows()).toEqual([["Ana", "•••", "75%"], ["Ben", "•••", "25%"]]);
  });

  it("opens the Tags and people tab on the saved range", () => {
    expect(spendingByMemberCard.id).toBe("spending_by_member");
    expect(spendingByMemberCard.target(ctx({ reportsPreset: "last_12" }))).toEqual({ page: "reports", tab: "people", preset: "last_12" });
  });

  it("shows the same rows as the Reports page for the same data", () => {
    page(s, MEMBERS, SPEND);
    const onPage = [...s.container.querySelectorAll("[data-report-members] [data-breakdown-row]")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(onPage).toEqual([["Ana", "$80.00", "80%"], ["Ben", "$20.00", "20%"]]);
    card(ctx({ familyMembers: MEMBERS, transactions: SPEND }));
    expect(rows()).toEqual(onPage);
  });
});
