// VS-121: today's month for the Household cards. The Household page follows the Budget page's month, so the
// Dashboard reads its own.
import { useEffect } from "react";
import type { CardContext } from "../features/dashboard/cards/types";
import { useFinancialRead } from "../shared/hooks/useFinancialRead";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import type { BudgetSnapshot } from "../shared/native/financialContracts";
import { householdNeeds } from "./dashboardReturn";

/** `now`'s month, and its spending per member while the card that needs it is on the showing Dashboard: read
 * again on every entry and when `revision` changes. A reply for another month is never given out, and App is
 * remounted per profile. A failed read is only flagged, for the card to say. */
export function useHouseholdMonth(cardsReady: boolean, widgets: readonly WidgetId[], revision: string, now: Date): NonNullable<CardContext["household"]> {
  const { data, state, refresh } = useFinancialRead<BudgetSnapshot>();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const key = `${year}-${month}`;
  const wanted = cardsReady && householdNeeds(widgets).memberBudget;
  useEffect(() => {
    if (!wanted) return;
    refresh(key, (client) => client.budget(year, month)).catch(() => {});
  }, [wanted, key, year, month, revision, refresh]);
  return {
    monthLabel: new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    year,
    month,
    memberActuals: wanted && data?.key === key ? data.value.members : null,
    failed: wanted && state?.key === key && state.error != null,
  };
}
