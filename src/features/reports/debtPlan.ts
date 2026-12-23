// Which debts a payoff plan covers and whether there is one to ask for. Shared by App, the Dashboard card
// (VS-119) and the planner's strategy names.
import { groupOf, owedAmount } from "../../shared/lib/accountGroups";
import type { ReportSelections } from "../../shared/lib/reportSelections";
import type { Account } from "../../shared/lib/types";

export const DEBT_STRATEGY_OPTIONS: { value: string; label: string }[] = [
  { value: "snowball", label: "Snowball (smallest balance first)" },
  { value: "avalanche", label: "Avalanche (highest rate first)" },
];

/** The debts the Cash Flow page's planner lists: credit cards and loans with money owed, left-out ones included. */
export function listedDebts(accounts: Account[]): Account[] {
  return accounts.filter((a) => {
    const g = groupOf(a.account_type);
    return (g === "credit" || g === "loan") && owedAmount(a) > 0;
  });
}

/** The listed debts that are in the payoff plan. */
export function includedDebts(accounts: Account[]): Account[] {
  return listedDebts(accounts).filter((a) => !a.excluded_from_debt_payoff);
}

export type DebtPlanStatus = "no_debt" | "all_excluded" | "needs_minimums" | "ready";

/** Whether the Dashboard can ask for a payoff plan, and if not, why. */
export function debtPlanStatus(accounts: Account[], choices: ReportSelections["debt"]): DebtPlanStatus {
  if (listedDebts(accounts).length === 0) return "no_debt";
  const included = includedDebts(accounts);
  if (included.length === 0) return "all_excluded";
  return included.every((a) => choices.minimums[a.id]?.trim()) ? "ready" : "needs_minimums";
}
