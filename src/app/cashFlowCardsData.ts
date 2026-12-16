// VS-119: how App keeps each Cash Flow figure with what it was read for, so a Dashboard card is never given
// figures for another selection, and when the debt card may ask for a payoff plan.
import { useCallback, useRef, useState } from "react";
import { groupOf, owedAmount } from "../shared/lib/accountGroups";
import type { ReportSelections } from "../shared/lib/reportSelections";
import type { Account } from "../shared/lib/types";

/** The held value, only when it was read for `key`. */
export function valueFor<T>(held: { key: string; value: T } | null, key: string | null): T | null {
  return held && held.key === key ? held.value : null;
}

/** One read that only the latest request can publish, keeping what it was read for. A failure is kept the same
 * way and passed on; an older request's answer or failure is dropped. */
export function useKeyedRead<T>() {
  const sequence = useRef(0);
  const [held, setHeld] = useState<{ key: string; value: T } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const load = useCallback(async (key: string, read: () => Promise<T>) => {
    const request = ++sequence.current;
    setFailedKey(null);
    try {
      const value = await read();
      if (request === sequence.current) setHeld({ key, value });
    } catch (e) {
      if (request !== sequence.current) return;
      setFailedKey(key);
      throw e;
    }
  }, []);
  const clear = useCallback(() => setHeld(null), []);
  return { held, failedKey, load, clear };
}

type DebtChoices = ReportSelections["debt"];

/** The debts the Cash Flow page's planner lists: credit cards and loans with money owed, left-out ones included. */
function listedDebts(accounts: Account[]): Account[] {
  return accounts.filter((a) => {
    const g = groupOf(a.account_type);
    return (g === "credit" || g === "loan") && owedAmount(a) > 0;
  });
}

export type DebtPlanStatus = "no_debt" | "all_excluded" | "needs_minimums" | "ready";

/** Whether the Dashboard can ask for a payoff plan, and if not, why. */
export function debtPlanStatus(accounts: Account[], choices: DebtChoices): DebtPlanStatus {
  const listed = listedDebts(accounts);
  if (listed.length === 0) return "no_debt";
  const included = listed.filter((a) => !a.excluded_from_debt_payoff);
  if (included.length === 0) return "all_excluded";
  return included.every((a) => choices.minimums[a.id]?.trim()) ? "ready" : "needs_minimums";
}

/** `debt_payoff_projection`'s arguments as the page's planner sends them, or null when there is no plan to ask for. */
export function debtPlanArgs(accounts: Account[], choices: DebtChoices) {
  if (debtPlanStatus(accounts, choices) !== "ready") return null;
  return {
    strategy: choices.strategy,
    extraPayment: choices.extraPayment.trim() || "0",
    minimums: listedDebts(accounts).map((a) => ({ account_id: a.id, minimum_payment: choices.minimums[a.id]?.trim() || "0" })),
  };
}

/** What a plan was worked out from: the arguments, and the account figures the command reads for itself. */
export function debtPlanKey(accounts: Account[], args: ReturnType<typeof debtPlanArgs>): string | null {
  return args && JSON.stringify([args, listedDebts(accounts).map((a) => [a.id, owedAmount(a), a.interest_rate, a.excluded_from_debt_payoff])]);
}
