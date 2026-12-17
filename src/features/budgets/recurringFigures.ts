import type { Recurring } from "../../shared/lib/types";

/** A single item's cost normalized onto a common monthly footing, purely
 * for sorting/display in the Audit table — mirrors
 * `Store::monthly_multiplier` (core/src/store.rs) exactly, but this one
 * row at a time is a trivial enough calculation that it doesn't need a
 * backend round-trip, same reasoning as the calendar's own cadence math
 * (see `projectOccurrencesInMonth`). The *aggregate* totals (the numbers that
 * actually need to add up correctly) come from the backend's `recurring_totals`
 * instead — see that method's doc comment for why summing this client-side used
 * to be a real, silent bug. */
export function normalizedMonthlyCost(item: { amount: string; cadence: string }): number {
  const amount = parseFloat(item.amount);
  const multiplier =
    item.cadence === "weekly" ? 52 / 12 : item.cadence === "biweekly" ? 26 / 12 : item.cadence === "annual" ? 1 / 12 : 1;
  return Math.abs(amount) * multiplier;
}

/** Every item, highest monthly cost first: the order of the Recurring page's Audit view. */
export function auditRows(recurring: Recurring[]): Recurring[] {
  return [...recurring].sort((a, b) => normalizedMonthlyCost(b) - normalizedMonthlyCost(a));
}

/** The Audit rows that are bills and not cancelled, for the Dashboard's "Bill costs" card. */
export function auditBills(recurring: Recurring[]): Recurring[] {
  return auditRows(recurring).filter((item) => parseFloat(item.amount) < 0 && item.status !== "canceled");
}
