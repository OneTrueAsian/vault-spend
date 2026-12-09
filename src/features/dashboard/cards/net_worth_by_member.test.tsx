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

import { netWorthByMemberCard } from "./net_worth_by_member";

const MEMBERS = [{ id: 1, name: "Ana" }, { id: 2, name: "Ben" }];
function account(over: Partial<Account>): Account {
  return {
    id: 1, name: "Everyday", account_type: "checking", starting_balance: "0.00", current_balance: "100.00", institution: null, mask: null,
    interest_rate: null, excluded_from_debt_payoff: false, member_id: null, member_name: null, checkpoint_date: null, icon_key: null,
    import_flip_signs: null, hidden: false, ...over,
  };
}
const ACCOUNTS = [
  account({ id: 1, current_balance: "1000.00", member_id: 1, member_name: "Ana" }),
  account({ id: 2, current_balance: "250.00", member_id: 2, member_name: "Ben" }),
  account({ id: 3, current_balance: "75.00" }),
];
const ASSETS: Asset[] = [{ id: 1, name: "Car", asset_type: "vehicle", value: "5000.00", valued_on: "2026-10-01", notes: null, member_id: 1, member_name: "Ana" }];

describe("net_worth_by_member card (VS-118)", () => {
  const s = setup();
  const card = (c: CardContext) => s.show(<div className="card">{netWorthByMemberCard.render(c, "summary")}</div>);
  const rows = () => [...s.container.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

  it("is called Net worth by person and calls money with no owner Shared", () => {
    card(ctx({ familyMembers: MEMBERS, accounts: ACCOUNTS, assets: ASSETS }));
    expect(s.container.textContent).toContain("Net worth by person");
    expect(s.container.textContent).not.toContain("Unassigned");
    expect(rows()).toEqual([["Ana", "$6,000.00"], ["Ben", "$250.00"], ["Shared", "$75.00"]]);
  });

  it("keeps the same figures as the Reports page, which still says Unassigned", () => {
    page(s, MEMBERS, [], ACCOUNTS, ASSETS);
    const onPage = [...s.container.querySelectorAll("table.ledger")].map((t) => t.textContent).find((t) => t?.includes("Net Worth"))!;
    expect(onPage).toContain("Unassigned");
    const pageRows = [...s.container.querySelectorAll("table.ledger")].find((t) => t.textContent?.includes("Net Worth"))!.querySelectorAll("tbody tr");
    const pageCells = [...pageRows].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(pageCells).toEqual([["Ana", "$6,000.00"], ["Ben", "$250.00"], ["Unassigned", "$75.00"]]);
    card(ctx({ familyMembers: MEMBERS, accounts: ACCOUNTS, assets: ASSETS }));
    expect(rows()).toEqual(pageCells.map(([n, a]) => [n === "Unassigned" ? "Shared" : n, a]));
  });

  it("keeps its empty text when there are no family members", () => {
    card(ctx({ accounts: ACCOUNTS }));
    expect(s.container.textContent).toContain("Add a family member from the Household tab to see this breakdown.");
    expect(s.container.querySelector("table")).toBeNull();
  });

  it("uses the context's amount formatter and a long name still wraps", () => {
    card(ctx({ familyMembers: MEMBERS, accounts: ACCOUNTS, formatAmount: () => "•••" }));
    expect(rows()[0]).toEqual(["Ana", "•••"]);
    expect(s.container.querySelector("td")?.className).toBe("member-name-cell");
  });

  it("opens the Tags and people tab", () => {
    expect(netWorthByMemberCard.id).toBe("net_worth_by_member");
    expect(netWorthByMemberCard.target(ctx())).toEqual({ page: "reports", tab: "people" });
  });
});
