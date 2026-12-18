// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { Account, DebtPayoffPlan } from "../../../shared/lib/types";
import { DebtPayoffPlannerSection } from "../../reports/DebtPayoffPlanner";
import { debtPayoffCard } from "./debt_payoff";
import type { CardContext, CashFlowCardsData } from "./types";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
import { DEFAULT_REPORT_SELECTIONS } from "../../../shared/lib/reportSelections";

const account = (id: number, name: string, account_type: string, starting: string, current: string, extra: Partial<Account> = {}) =>
  ({ id, name, account_type, starting_balance: starting, current_balance: current, interest_rate: null, excluded_from_debt_payoff: false, ...extra }) as Account;
const visa = account(2, "Visa", "credit", "1000.00", "400.00"); // owes 600
const car = account(3, "Car loan", "loan", "0.00", "2500.00");
const left = account(5, "Store card", "credit", "1000.00", "900.00", { excluded_from_debt_payoff: true });
const checking = account(1, "Everyday", "checking", "0.00", "500.00");
const DEBTS = [checking, visa, car, left];

const saved = { strategy: "avalanche", extraPayment: "50", minimums: { 2: "25", 3: "100" } };
// The later date is first, so the headline cannot just take the last line.
const PLAN: DebtPayoffPlan = {
  per_account: [
    { account_id: 3, account_name: "Car loan", starting_balance: "2500.00", payoff_date: "2028-03-01", total_interest_paid: "120.50" },
    { account_id: 2, account_name: "Visa", starting_balance: "600.00", payoff_date: "2027-01-01", total_interest_paid: "14.25" },
  ],
  total_months: 16,
  total_interest_paid: "134.75",
};

const data = (over: Partial<CashFlowCardsData> = {}): CashFlowCardsData => ({
  range: 3, cashFlow: null, yoy: null, forecastDays: 30, forecast: null, month: { year: 2026, month: 11 },
  monthData: null, previousMonthSpending: [], sixMonths: null, debt: saved, debtPlan: PLAN, failed: {},
  ...over,
});
const ctx = (cashFlowCards?: CashFlowCardsData, over: Partial<CardContext> = {}): CardContext => ({
  accounts: DEBTS, assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, cashFlowCards,
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(), ...over,
});

describe("debt_payoff card (VS-119)", () => {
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
  const show = (node: ReactNode) => act(() => { root.render(node); });
  const card = (c: CardContext, detail: CardDetail = "summary") => show(<div className="card">{debtPayoffCard.render(c, detail)}</div>);
  const tables = () => [...container.querySelectorAll("table")].map((t) => [...t.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent)));
  const text = () => container.textContent ?? "";
  const balances = [["Debt", "Balance"], ["Visa", "$600.00"], ["Car loan", "$2,500.00"]];
  const expectNoPlan = () => {
    expect(text()).not.toContain("Debt-free in");
    expect(text()).not.toContain("interest");
    expect(text()).not.toContain("Never");
  };

  it("keeps the balance list and total line, leaving out excluded and non-debt accounts", () => {
    card(ctx(data()));
    expect(text()).toContain("Debt payoff planner");
    expect(tables()).toEqual([balances]);
    expect(text()).toContain("$3,100.00 total across 2 debts.");
    card(ctx(data(), { accounts: [visa] }));
    expect(text()).toContain("$600.00 total across 1 debt.");
  });

  it("gives the months, the latest payoff date, total interest and the assumptions", () => {
    card(ctx(data()));
    expect(text()).toContain("Debt-free in 16 months (March 2028)");
    expect(text()).toContain("Total interest: $134.75");
    expect(text()).toContain("Avalanche (highest rate first), $50.00 extra a month, using your saved minimum payments.");
  });

  it("says one month in the singular, and names the other strategy with no extra payment", () => {
    card(ctx(data({ debt: { ...saved, strategy: "snowball", extraPayment: "  " }, debtPlan: { ...PLAN, total_months: 1 } })));
    expect(text()).toContain("Debt-free in 1 month (March 2028)");
    expect(text()).toContain("Snowball (smallest balance first), $0.00 extra a month");
  });

  it("gives no date for a plan with no debt lines", () => {
    card(ctx(data({ debtPlan: { per_account: [], total_months: 0, total_interest_paid: "0" } })));
    expect(text()).toContain("Debt-free in 0 months");
    expect(text()).not.toContain("months (");
  });

  it("says Never when a debt does not clear", () => {
    const never = { ...PLAN, total_months: null, per_account: [{ ...PLAN.per_account[0], payoff_date: null }, PLAN.per_account[1]] };
    card(ctx(data({ debtPlan: never })), "full");
    expect(text()).not.toContain("Debt-free in");
    expect(tables()[1][1]).toEqual(["Car loan", "Never at this payment level", "$120.50"]);
    expect(container.querySelector("strong")!.textContent).toBe("Never at this payment level");
  });

  it("adds the per-debt table only in Full detail", () => {
    card(ctx(data()), "summary");
    expect(tables()).toHaveLength(1);
    card(ctx(data()), "full");
    expect(tables()).toEqual([balances, [["Debt", "Payoff date", "Interest paid"], ["Car loan", "Mar 1, 2028", "$120.50"], ["Visa", "Jan 1, 2027", "$14.25"]]]);
  });

  it("asks for minimum payments when any included debt has none, whatever plan is held", () => {
    card(ctx(data({ debt: { ...saved, minimums: { 2: "25" } } })), "full");
    expect(text()).toContain("Add minimum payments to see your debt-free date.");
    expect(tables()).toEqual([balances]);
    expectNoPlan();
  });

  it("shows the failed message, not the ask for minimums, when the saved choices could not be read", () => {
    card(ctx(data({ debt: DEFAULT_REPORT_SELECTIONS.debt, debtPlan: null, failed: { debtPlan: true } })), "full");
    expect(text()).toContain("Could not work out a payoff plan. Check your figures in the planner.");
    expect(text()).not.toContain("Add minimum payments");
    expect(tables()).toEqual([balances]);
    expectNoPlan();
  });

  it("says it could not work out a plan, even when an older plan is held", () => {
    for (const debtPlan of [null, PLAN]) {
      card(ctx(data({ debtPlan, debt: { ...saved, extraPayment: "abc" }, failed: { debtPlan: true } })), "full");
      expect(text()).toContain("Could not work out a payoff plan. Check your figures in the planner.");
      expect(tables()).toEqual([balances]);
      expectNoPlan();
    }
  });

  it("says Loading until the plan arrives, with the balances already shown", () => {
    for (const cards of [undefined, data({ debtPlan: null })]) {
      card(ctx(cards), "full");
      expect(text()).toContain("Loading…");
      expect(tables()).toEqual([balances]);
      expect(text()).not.toContain("Add minimum payments");
      expectNoPlan();
    }
  });

  it("says there is no debt, or that every debt is left out, with or without the Cash Flow data", () => {
    for (const cards of [undefined, data(), data({ failed: { debtPlan: true } })]) {
      card(ctx(cards, { accounts: [checking] }), "full");
      expect(text()).toBe("Debt payoff plannerNo debt to pay off — nice.");
      card(ctx(cards, { accounts: [checking, left] }), "full");
      expect(text()).toBe("Debt payoff plannerAll your debts are left out of the payoff plan.");
    }
  });

  it("opens the Debt payoff tab and draws no link of its own", () => {
    expect(debtPayoffCard.id).toBe("debt_payoff");
    expect(debtPayoffCard.target(ctx())).toEqual({ page: "cashflow", tab: "debt" });
    card(ctx(data()), "full");
    expect(container.querySelector(".clickable-row, [role=link]")).toBeNull();
  });

  it("shows the same months, interest and per-debt rows as the planner for the same plan", async () => {
    await act(async () => {
      root.render(
        <DebtPayoffPlannerSection accounts={DEBTS} choices={saved} onChangeChoices={() => {}} onCalculateDebtPayoff={vi.fn().mockResolvedValue(PLAN)}
          onSetAccountInterestRate={() => {}} onSetAccountExcludedFromDebtPayoff={() => {}} layoutWidgets={[]} onPinWidget={() => {}} />,
      );
    });
    await act(async () => { container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    const pageRows = tables()[1];
    const [months, interest] = [...container.querySelectorAll(".stat-value")].map((v) => v.textContent!);
    expect(months).toBe("16 mo");
    card(ctx(data()), "full");
    expect(tables()[1]).toEqual(pageRows);
    expect(text()).toContain(`Debt-free in ${months.replace(" mo", "")} months`);
    expect(text()).toContain(`Total interest: ${interest}`);
  });
});
