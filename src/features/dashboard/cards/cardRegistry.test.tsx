// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "get_current_generation" ? 1 : null)) }));

import { DashboardView } from "../DashboardView";
import { CARD_REGISTRY } from "./cardRegistry";
import { startPrivacyMask } from "../../../shared/lib/privacy";
import { adjusted, comparableIncome, metric, response, result } from "../../comparisons/testFixtures";
import type { CardView, MetricId } from "../../comparisons/types";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";
import type { Transaction } from "../../../shared/lib/types";
import type { CardModule, CashFlowCardsData } from "./types";
import type { FixedWidgetId, WidgetId } from "../../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = ComponentProps<typeof DashboardView>;

function props(over: Partial<Props> = {}): Props {
  return {
    accounts: [],
    netWorthHistory: [],
    accountContributionDeltas: [],
    spendingThisMonth: [],
    report: null,
    recurring: [],
    recurringMatches: [],
    recurringTotals: { monthly_expense: "0.00", monthly_income: "0.00", annual_expense: "0.00", annual_income: "0.00" },
    monthReviewOffer: null,
    onOpenMonthReview: vi.fn(),
    transactions: [],
    budgetAlerts: [],
    insights: [],
    avgMonthlySpend: "2000.00",
    assetsTotal: 0,
    assets: [],
    holdings: [],
    familyMembers: [],
    buckets: [],
    categories: [],
    categoryIconMap: {},
    layoutWidgets: ["income_summary"],
    cardWidths: {},
    onSetLayout: vi.fn(),
    onSetLayoutWidgets: vi.fn(),
    onOpenAddWidget: vi.fn(),
    onOpenTransactions: vi.fn(),
    onOpenRecurring: vi.fn(),
    onOpenBudget: vi.fn(),
    onOpenAccounts: vi.fn(),
    onOpenBuckets: vi.fn(),
    onOpenUncategorized: vi.fn(),
    safeToSpendForecast: null,
    safeToSpendEnabled: false,
    onAddTransaction: vi.fn(),
    onAddAccount: vi.fn(),
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const added: FixedWidgetId[] = [];
// The tests below swap stub modules in; put the real ones back afterwards.
const originals = { ...CARD_REGISTRY };

function register(id: FixedWidgetId, over: Partial<CardModule> = {}) {
  CARD_REGISTRY[id] = {
    id,
    render: (_ctx, detail) => <div>Stub {id} at {detail}</div>,
    target: (ctx) => ({ page: "reports", tab: "income", preset: ctx.reportsPreset }),
    ...over,
  };
  added.push(id);
}

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  for (const id of added.splice(0)) {
    if (originals[id]) CARD_REGISTRY[id] = originals[id];
    else delete CARD_REGISTRY[id];
  }
});

async function render(p: Props) {
  await act(async () => {
    root.render(<DashboardView {...p} />);
  });
}

const links = () => [...container.querySelectorAll<HTMLElement>(".clickable-row")].filter((el) => el.textContent?.includes("Open full report"));

describe("Dashboard card registry (VS-118)", () => {
  it("draws a registered card with exactly one Open full report link, and the link opens the module's target", async () => {
    register("income_summary");
    const onOpenReport = vi.fn();
    await render(props({ reportsPreset: "last_12", onOpenReport }));
    expect(container.textContent).toContain("Stub income_summary at summary");
    expect(links()).toHaveLength(1);
    expect(links()[0].title).toBe("Open the full report");
    act(() => links()[0].click());
    expect(onOpenReport).toHaveBeenCalledWith({ page: "reports", tab: "income", preset: "last_12" });
  });

  it("defaults the preset to last_6 and a missing onOpenReport to a no-op", async () => {
    register("income_summary");
    await render(props());
    expect(() => act(() => links()[0].click())).not.toThrow();
  });

  it("passes the report data and amount formatter into the context", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props({ reportSnapshotLoading: true }));
    expect(seen).toMatchObject({ reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: true, comparisons: null });
    expect(seen!.formatAmount("12.5")).toContain("12.50");
  });

  it("passes the failed flags into the context, false by default", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props());
    expect(seen).toMatchObject({ reportSnapshotFailed: false, comparisonsFailed: false });
    await render(props({ reportSnapshotFailed: true, comparisonsFailed: true }));
    expect(seen).toMatchObject({ reportSnapshotFailed: true, comparisonsFailed: true });
  });

  it("passes whether comparisons are set up into the context, null until read", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props());
    expect(seen).toMatchObject({ comparisonsConfigured: null });
    await render(props({ comparisonsConfigured: false }));
    expect(seen).toMatchObject({ comparisonsConfigured: false });
    await render(props({ comparisonsConfigured: true }));
    expect(seen).toMatchObject({ comparisonsConfigured: true });
  });

  it("renders nothing, and does not crash, for an id with no content and no module", async () => {
    added.push("income_summary");
    delete CARD_REGISTRY.income_summary;
    await render(props());
    expect(container.textContent).not.toContain("Stub");
    expect(links()).toHaveLength(0);
  });

  it("gives a card with a detail setting Full only when saved as full, and a card without one always Summary", async () => {
    register("income_flow");
    register("income_summary");
    const layoutWidgets: WidgetId[] = ["income_flow", "income_summary"];
    await render(props({ layoutWidgets, cardDetails: { income_flow: "full", income_summary: "full" } }));
    expect(container.textContent).toContain("Stub income_flow at full");
    expect(container.textContent).toContain("Stub income_summary at summary");
    await render(props({ layoutWidgets, cardDetails: {} }));
    expect(container.textContent).toContain("Stub income_flow at summary");
  });

  it("hides every amount on the Reports, Cash Flow, Investments, Budget and Recurring cards with Hide amounts on, in text and in every attribute", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    const ids = ["income_summary", "income_flow", "categories_by_month", "daily_spending", "spending_by_member", "spending_by_tag", "net_worth_by_member",
      "savings_rate_trend", "year_by_year", "comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt",
      "income_vs_expenses", "cashflow_last_year", "six_months", "cash_forecast",
      "top_categories", "top_merchants", "debt_payoff",
      "allocation", "target_allocation", "portfolio_summary", "portfolio_history", "holdings", "goal_projection", "money_put_in",
      "budget_plan", "recurring_totals", "bill_audit", "bill_calendar", "own_and_owe", "property_valuables", "household_spending", "household_budget"] as FixedWidgetId[];
    const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
    const snapshot = {
      fromYear: 2026, fromMonth: 6, toYear: 2026, toMonth: 11,
      cells: months.flatMap((m, i) => ["Rent", "Groceries", "Fuel"].map((category, c) => ({ month: m, category, amount: `${(c + 1) * 100 + i * 7}.25` }))),
      flow: {
        months: months.map((m) => ({ year: 2026, month: Number(m.slice(5)), month_label: m, income: "3210.50", expense: "1234.56" })),
        top_categories: [], top_merchants: [], total_income: "19263.00", total_expense: "7407.36",
      },
      daily: [{ date: "2026-11-02", amount: "1234.56" }, { date: "2026-11-05", amount: "87.65" }],
    } as unknown as ReportSnapshot;
    const tx = (id: number, date: string, amount: string, over: Partial<Transaction> = {}) => ({
      id, transfer_counterpart_id: null, date, description: "Test", amount, category: "Dining Out", category_source: "user", confidence: null, account_id: 1,
      account_name: "Everyday", applied_to_debt: null, principal_amount: null, split_count: 0, tags: [], member_id: null, member_name: null, notes: null,
      excluded_from_budget: false, ...over,
    }) as Transaction;
    const transactions = [
      tx(1, "2026-10-05", "-123.45", { member_id: 1, member_name: "Jordan", tags: ["trip"] }), tx(2, "2026-10-06", "-67.89", { member_id: 2, member_name: "Alex", tags: ["trip"] }),
      tx(3, "2026-09-06", "2500.75", { category: "Income" }), tx(4, "2026-11-04", "-45.50", { member_id: 1, member_name: "Jordan" }),
    ];
    const views = (["income", "spending", "savings", "investments", "debt"] as MetricId[]).map((m): CardView => ({
      ...comparableIncome(), metric: metric(m),
      result: result(m, "comparable", { localValue: "120000", reference: adjusted({ metric: m }), dollarDifference: "-15000", percentDifference: "-12.5" }),
    }));
    const layoutWidgets = ids as WidgetId[];
    const cardDetails = Object.fromEntries(ids.map((id) => [id, "full"])) as Record<string, "full">;
    const flowMonths = months.map((m) => ({ year: 2026, month: Number(m.slice(5)), month_label: m, income: "1000.50", expense: "1234.56" }));
    const cashFlowCards = {
      range: 6, cashFlow: { months: flowMonths, top_categories: [], top_merchants: [], total_income: "6003.00", total_expense: "7407.36" },
      yoy: { current: flowMonths, prior_year: flowMonths }, failed: {},
      month: { year: 2026, month: 11 },
      monthData: {
        months: [], top_categories: [{ category: "Rent", amount: "1234.56" }, { category: "Fuel", amount: "45.50" }],
        top_merchants: [{ description: "Corner Shop", amount: "1234.56" }], total_income: "0.00", total_expense: "1280.06",
      },
      previousMonthSpending: [{ category: "Rent", amount: "1000.00" }],
      debt: { strategy: "snowball", extraPayment: "1250.00", minimums: { 2: "25" } },
      debtPlan: {
        per_account: [{ account_id: 2, account_name: "Visa", starting_balance: "1234.56", payoff_date: "2027-03-01", total_interest_paid: "87.65" }],
        total_months: 4, total_interest_paid: "87.65",
      },
      sixMonths: snapshot, forecastDays: 30,
      forecast: {
        uses_recurring: true, start_balance: "1234.56", daily_baseline: "-45.50", enough_history: true, events: [],
        points: [{ date: "2026-11-16", balance: "1234.56" }, { date: "2026-11-17", balance: "87.65" }],
      },
    } as unknown as CashFlowCardsData;
    const investmentCards = {
      holdings: [{ id: 1, account_id: 9, account_name: "Brokerage", symbol: "VTI", name: "Total market", shares: "1", price: "1234.56", cost_basis: "1000.00",
        asset_class: "US Stocks", value: "1234.56", gain_loss: "234.56", prev_close: null, day_gain_loss: null }],
      history: [{ date: "2026-11-01", value: "1111.11" }, { date: "2026-11-15", value: "1234.56" }], targets: [{ asset_class: "US Stocks", percent: "60" }], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
      livePrices: { enabled: true, lastTried: "2026-11-15 09:00" }, moneyPutInFailed: false,
      moneyPutIn: {
        accumulations: [{ account_id: 9, months: [], total_in: "1000.00", total_out: "0.00", net: "1000.00", first_deposit: null, deposit_count: 0,
          plan: { monthly_contribution: "100", annual_return_pct: "7", withdraw_month: "2040-01", withdraw_years: null } }],
        inflationPct: "3",
      },
    };
    const maskedProps = props({
      cashFlowCards, investmentCards,
      assets: [{ id: 1, name: "Home", asset_type: "real_estate", value: "2345.67", valued_on: "2026-11-01", notes: null, member_id: null, member_name: null } as never],
      recurring: [{ id: 1, merchant: "Rent", category: null, amount: "-1234.56", cadence: "monthly", anchor_date: "2026-11-01", next_date: "2026-12-01", status: "keep" } as never],
      recurringTotals: { monthly_expense: "1234.56", monthly_income: "5000.00", annual_expense: "14814.72", annual_income: "60000.00" },
      report: {
        month_label: "November 2026",
        budget_actuals: [
          { category: "Rent", budget_group: "fixed", budgeted: "1234.56", actual: "1500.25", cap_enabled: false, rollover: "12.50", rollover_enabled: true },
          { category: "Fuel", budget_group: "flexible", budgeted: "100.00", actual: "45.50", cap_enabled: false, rollover: "0", rollover_enabled: false },
          { category: "Paycheck", budget_group: "income", budgeted: "5000.00", actual: "4000.00", cap_enabled: false, rollover: "0", rollover_enabled: false },
        ],
      } as never,
      layoutWidgets, cardDetails, reportSnapshot: snapshot, transactions, comparisons: response({}, views).report, comparisonsConfigured: true,
      familyMembers: [{ id: 1, name: "Jordan" }, { id: 2, name: "Alex" }] as never,
      household: {
        monthLabel: "November 2026", year: 2026, month: 11, failed: false,
        memberActuals: [{ category: "Rent", budget_group: "fixed", budgeted: "1234.56", actual: "1500.25", member_id: 1, member_name: "Jordan" }],
      },
      accounts: [{ id: 1, name: "Everyday", account_type: "checking", starting_balance: "4000.00", current_balance: "4321.09", member_id: 1, member_name: "Jordan", hidden: false } as never,
        { id: 2, name: "Visa", account_type: "credit", starting_balance: "2000.00", current_balance: "765.44", interest_rate: null, excluded_from_debt_payoff: false, hidden: false } as never,
        { id: 9, name: "Brokerage", account_type: "investment", starting_balance: "0.00", current_balance: "1234.56", hidden: false } as never],
    });
    await render(maskedProps);
    const amount = /[-−–]?\$\s?\d/;
    const card = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
    for (const id of ids) expect([id, card(id).textContent ?? ""]).not.toEqual([id, ""]);
    // The charts' tooltips exist only while a point is hovered.
    for (const id of ["income_vs_expenses", "cashflow_last_year", "cash_forecast"]) {
      act(() => { card(id).querySelector('rect[fill="transparent"]')!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
      expect(card(id).querySelector(".chart-tooltip-text")).not.toBeNull();
    }
    document.documentElement.setAttribute("data-privacy", "on");
    const stop = startPrivacyMask(container);
    try {
      for (const id of ids) {
        expect([id, amount.test(card(id).textContent ?? "")]).toEqual([id, false]);
        for (const el of card(id).querySelectorAll("*")) {
          for (const attr of el.getAttributeNames()) expect([id, attr, amount.test(el.getAttribute(attr) ?? "")]).toEqual([id, attr, false]);
        }
      }
      // With a single point, Portfolio value over time is a sentence that holds an amount.
      await render({ ...maskedProps, investmentCards: { ...investmentCards, history: investmentCards.history.slice(0, 1) } });
      expect(card("portfolio_history").textContent).toContain("(first point: •••• on ");
      expect(amount.test(card("portfolio_history").textContent ?? "")).toBe(false);
      await render(maskedProps);
      // Debt payoff at both details: the plan with its per-debt table, then without it.
      const debtCard = () => {
        expect(card("debt_payoff").textContent).toContain("Debt-free in 4 months");
        expect(amount.test(card("debt_payoff").textContent ?? "")).toBe(false);
        for (const el of card("debt_payoff").querySelectorAll("*")) {
          for (const attr of el.getAttributeNames()) expect([attr, amount.test(el.getAttribute(attr) ?? "")]).toEqual([attr, false]);
        }
        return card("debt_payoff").querySelectorAll("table").length;
      };
      expect(debtCard()).toBe(2);
      await render({ ...maskedProps, cardDetails: {} });
      expect(debtCard()).toBe(1);
      await render(maskedProps);
      // Six months' details popover is drawn on the page body, outside the card.
      act(() => card("six_months").querySelector<HTMLButtonElement>(".stacked-rows-track")!.click());
      const popover = document.querySelector<HTMLElement>(".chart-details")!;
      expect(popover.textContent).toContain("••••");
      expect(amount.test(popover.textContent ?? "")).toBe(false);
      for (const el of [popover, ...popover.querySelectorAll("*")]) {
        for (const attr of el.getAttributeNames()) expect([attr, amount.test(el.getAttribute(attr) ?? "")]).toEqual([attr, false]);
      }
      // The mask is really on: the cards that draw money show it.
      for (const id of ["income_summary", "income_flow", "categories_by_month", "daily_spending", "year_by_year", "comparison_income", "income_vs_expenses", "cashflow_last_year", "six_months", "cash_forecast", "top_categories", "top_merchants", "debt_payoff", "allocation", "portfolio_summary", "portfolio_history", "holdings", "goal_projection", "money_put_in", "budget_plan", "recurring_totals", "bill_audit", "bill_calendar", "own_and_owe", "property_valuables", "household_spending", "household_budget"]) expect([id, card(id).textContent]).toEqual([id, expect.stringContaining("••••")]);
    } finally {
      document.documentElement.removeAttribute("data-privacy");
      stop();
      vi.useRealTimers();
    }
  }, 30000); // renders 36 cards; took 6 s on a loaded hosted runner against the 5 s default
});
