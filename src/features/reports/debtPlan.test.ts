// VS-119: which debts the payoff plan covers, and whether the Dashboard can ask for one.
import { describe, expect, it } from "vitest";
import type { Account } from "../../shared/lib/types";
import { debtPlanStatus, includedDebts, listedDebts } from "./debtPlan";

const account = (id: number, account_type: string, starting: string, current: string, extra: Partial<Account> = {}) =>
  ({ id, name: `Account ${id}`, account_type, starting_balance: starting, current_balance: current, interest_rate: null, excluded_from_debt_payoff: false, ...extra }) as Account;
const cash = account(1, "checking", "0", "500");
const card = account(2, "credit", "1000", "400"); // owes 600
const loan = account(3, "loan", "0", "2500", { interest_rate: "5" });
const paidCard = account(4, "credit", "1000", "1000");
const excluded = account(5, "credit", "1000", "900", { excluded_from_debt_payoff: true });
const choices = (minimums: Record<number, string> = {}, extraPayment = "0") => ({ strategy: "avalanche", extraPayment, minimums });

describe("listedDebts and includedDebts", () => {
  it("are the credit cards and loans with money owed, without and with the left-out ones dropped", () => {
    const all = [cash, card, loan, paidCard, excluded];
    expect(listedDebts(all)).toEqual([card, loan, excluded]);
    expect(includedDebts(all)).toEqual([card, loan]);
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
  });
  it("is ready when every included debt has one, whatever left-out or paid-off debts have", () => {
    expect(debtPlanStatus([cash, card, loan, paidCard, excluded], choices({ 2: "25", 3: "50" }))).toBe("ready");
  });
  it("is ready for text that is not a number: the command reports it", () => {
    expect(debtPlanStatus([card], choices({ 2: "abc" }))).toBe("ready");
  });
});
