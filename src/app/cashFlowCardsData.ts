// VS-119: how App keeps each Cash Flow figure with what it was read for, so a Dashboard card is never given
// figures for another selection, and what the debt card's payoff plan is asked with.
import { useCallback, useRef, useState } from "react";
import { owedAmount } from "../shared/lib/accountGroups";
import { debtPlanStatus, listedDebts } from "../features/reports/debtPlan";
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
