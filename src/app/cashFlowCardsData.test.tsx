// @vitest-environment jsdom
// VS-119: the pure helpers behind the Cash Flow cards' data, and the reader App keeps each figure in.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { DebtPayoffPlannerSection } from "../features/reports/DebtPayoffPlanner";
import { useAccountActions } from "../features/transactions/useAccountActions";
import type { Account } from "../shared/lib/types";
import { debtPlanArgs, debtPlanKey, debtPlanStatus, useKeyedRead, valueFor } from "./cashFlowCardsData";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = (id: number, account_type: string, starting: string, current: string, extra: Partial<Account> = {}) =>
  ({ id, name: `Account ${id}`, account_type, starting_balance: starting, current_balance: current, interest_rate: null, excluded_from_debt_payoff: false, ...extra }) as Account;
const cash = account(1, "checking", "0", "500");
const card = account(2, "credit", "1000", "400"); // owes 600
const loan = account(3, "loan", "0", "2500", { interest_rate: "5" });
const paidCard = account(4, "credit", "1000", "1000");
const excluded = account(5, "credit", "1000", "900", { excluded_from_debt_payoff: true });
const choices = (minimums: Record<number, string> = {}, extraPayment = "0") => ({ strategy: "avalanche", extraPayment, minimums });

describe("valueFor", () => {
  it("gives the value only for the key it was read for", () => {
    expect(valueFor({ key: "3", value: "a" }, "3")).toBe("a");
    expect(valueFor({ key: "3", value: "a" }, "6")).toBeNull();
    expect(valueFor({ key: "3", value: "a" }, null)).toBeNull();
    expect(valueFor(null, "3")).toBeNull();
  });
});

describe("debtPlanStatus", () => {
  it("says there is no debt when no credit card or loan has money owed", () => {
    expect(debtPlanStatus([cash, paidCard], choices())).toBe("no_debt");
  });
  it("says so when every debt with money owed is left out", () => {
    expect(debtPlanStatus([cash, excluded], choices({ 5: "20" }))).toBe("all_excluded");
  });
  it("needs minimum payments when any included debt has none saved", () => {
    expect(debtPlanStatus([card, loan], choices({ 2: "25" }))).toBe("needs_minimums");
    expect(debtPlanStatus([card, loan], choices({ 2: "25", 3: "  " }))).toBe("needs_minimums");
    expect(debtPlanArgs([card, loan], choices({ 2: "25" }))).toBeNull();
  });
  it("is ready when every included debt has one, whatever left-out or paid-off debts have", () => {
    expect(debtPlanStatus([cash, card, loan, paidCard, excluded], choices({ 2: "25", 3: "50" }))).toBe("ready");
  });
  it("is ready for text that is not a number: the command reports it", () => {
    expect(debtPlanStatus([card], choices({ 2: "abc" }))).toBe("ready");
  });
});

describe("debtPlanArgs", () => {
  it("asks for nothing unless the plan is ready", () => {
    expect(debtPlanArgs([cash], choices())).toBeNull();
    expect(debtPlanArgs([excluded], choices({ 5: "20" }))).toBeNull();
  });

  it("sends exactly what the page's planner sends on Calculate", async () => {
    const accounts = [cash, card, loan, paidCard, excluded];
    const saved = choices({ 2: " 25 ", 3: "50" }, "  ");
    const invoke = vi.fn().mockResolvedValue(null);
    function Page() {
      const actions = useAccountActions({ invoke, refresh: vi.fn(), setStatus: vi.fn(), accounts });
      return (
        <DebtPayoffPlannerSection accounts={accounts} choices={saved} onChangeChoices={() => {}} onCalculateDebtPayoff={actions.handleCalculateDebtPayoff}
          onSetAccountInterestRate={() => {}} onSetAccountExcludedFromDebtPayoff={() => {}} layoutWidgets={[]} onPinWidget={() => {}} />
      );
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    await act(async () => root.render(<Page />));
    await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    act(() => root.unmount());

    expect(invoke).toHaveBeenCalledWith("debt_payoff_projection", debtPlanArgs(accounts, saved));
    expect(debtPlanArgs(accounts, saved)).toEqual({
      strategy: "avalanche",
      extraPayment: "0",
      minimums: [{ account_id: 2, minimum_payment: "25" }, { account_id: 3, minimum_payment: "50" }, { account_id: 5, minimum_payment: "0" }],
    });
  });
});

describe("debtPlanKey", () => {
  const saved = choices({ 2: "25", 3: "50" });
  const key = (accounts: Account[], s = saved) => debtPlanKey(accounts, debtPlanArgs(accounts, s));
  it("is null when there is nothing to ask for", () => {
    expect(key([cash])).toBeNull();
  });
  it("changes with the choices, a balance, a rate or a debt being left out", () => {
    const base = key([card, loan]);
    expect(key([card, loan])).toBe(base);
    expect(key([card, loan], choices({ 2: "25", 3: "60" }))).not.toBe(base);
    expect(key([{ ...card, current_balance: "300" }, loan])).not.toBe(base);
    expect(key([card, { ...loan, interest_rate: "6" }])).not.toBe(base);
    expect(key([card, { ...loan, excluded_from_debt_payoff: true }])).not.toBe(base);
  });
});

describe("useKeyedRead", () => {
  function mount() {
    let owner!: ReturnType<typeof useKeyedRead<string>>;
    function Probe() { owner = useKeyedRead<string>(); return null; }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<Probe />));
    return () => owner;
  }
  const deferred = () => {
    let resolve!: (v: string) => void, reject!: (e: Error) => void;
    const promise = new Promise<string>((a, b) => { resolve = a; reject = b; });
    return { promise, resolve, reject };
  };

  it("keeps the latest request's value when an older one answers last", async () => {
    const owner = mount();
    const first = deferred(), second = deferred();
    let a!: Promise<void>, b!: Promise<void>;
    act(() => { a = owner().load("3", () => first.promise); b = owner().load("6", () => second.promise); });
    await act(async () => { second.resolve("six"); await b; });
    await act(async () => { first.resolve("three"); await a; });
    expect(owner().held).toEqual({ key: "6", value: "six" });
  });

  it("ignores an older request's failure", async () => {
    const owner = mount();
    const first = deferred(), second = deferred();
    let a!: Promise<void>, b!: Promise<void>;
    act(() => { a = owner().load("3", () => first.promise); b = owner().load("6", () => second.promise); });
    await act(async () => { first.reject(new Error("old")); await a; });
    expect(owner().failedKey).toBeNull();
    await act(async () => { second.resolve("six"); await b; });
  });

  it("records the key that failed, rethrows, and forgets it when read again", async () => {
    const owner = mount();
    await act(async () => { await expect(owner().load("3", () => Promise.reject(new Error("no")))).rejects.toThrow("no"); });
    expect(owner().failedKey).toBe("3");
    const retry = deferred();
    let again!: Promise<void>;
    act(() => { again = owner().load("3", () => retry.promise); });
    expect(owner().failedKey).toBeNull();
    await act(async () => { retry.resolve("ok"); await again; });
    expect(owner().held).toEqual({ key: "3", value: "ok" });
    act(() => owner().clear());
    expect(owner().held).toBeNull();
  });
});
