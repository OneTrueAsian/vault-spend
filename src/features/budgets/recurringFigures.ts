import { toLocalIsoDate } from "../../shared/lib/format";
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

/** The date `months` calendar months after `anchor`, keeping the anchor's own
 * day-of-month and clamping it into range only for a short month (Jan 31 + 1
 * month -> Feb 28/29, + 2 months -> Mar 31, not Mar 28). Counting from the anchor
 * rather than from the previous result is what stops a clamped day from sticking.
 * Same reasoning as the backend's `add_one_month` (core/src/store.rs),
 * reimplemented here since cadence projection is deliberately client-side and
 * self-contained (see `projectOccurrencesInMonth`'s doc comment). */
function addMonthsClamped(anchor: Date, months: number): Date {
  const daysInTarget = new Date(anchor.getFullYear(), anchor.getMonth() + months + 1, 0).getDate();
  return new Date(anchor.getFullYear(), anchor.getMonth() + months, Math.min(anchor.getDate(), daysInTarget));
}

function nthOccurrence(anchor: Date, cadence: string, n: number): Date {
  switch (cadence) {
    case "weekly":
      return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * n);
    case "biweekly":
      return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 14 * n);
    case "monthly":
      return addMonthsClamped(anchor, n);
    case "annual":
      return addMonthsClamped(anchor, 12 * n);
    default:
      // Unrecognized cadence string (`Recurring.cadence` is plain
      // `string`, not a literal union — see types.ts) — fall back to
      // monthly rather than looping forever or crashing.
      return addMonthsClamped(anchor, n);
  }
}

/** Every date `item` actually lands on within `year`/`month` (1-12),
 * walking forward from `anchor_date` by cadence step — pure and
 * self-contained (no backend round-trip) since `next_date` alone only
 * carries the *next single* occurrence, not every occurrence in an
 * arbitrary displayed month. Usually one date for monthly/annual items,
 * possibly several for weekly/biweekly ones. Capped at 2000 steps as a
 * safety net against a runaway loop; a real anchor/cadence pair never
 * comes close (a 10-year-old weekly item is ~520 steps to "now"). */
export function projectOccurrencesInMonth(item: { anchor_date: string; cadence: string }, year: number, month: number): string[] {
  const [ay, am, ad] = item.anchor_date.split("-").map(Number);
  const anchor = new Date(ay, am - 1, ad);
  let current = anchor;
  const targetStart = new Date(year, month - 1, 1);
  const targetEnd = new Date(year, month, 0);
  if (current > targetEnd) return [];

  const occurrences: string[] = [];
  let steps = 0;
  while (current <= targetEnd && steps < 2000) {
    if (current >= targetStart) occurrences.push(toLocalIsoDate(current));
    steps++;
    current = nthOccurrence(anchor, item.cadence, steps);
  }
  return occurrences;
}

/** A month as the calendar shows it: whole weeks of ISO dates (null outside the month), and what lands on each date. */
export function calendarMonth(
  recurring: Recurring[],
  year: number,
  month: number,
  todayIso = toLocalIsoDate(),
): { cells: (string | null)[]; byDate: Map<string, Recurring[]> } {
  const byDate = new Map<string, Recurring[]>();
  for (const item of recurring) {
    // A canceled item stays on the days before it was confirmed, and nothing after.
    const until = item.status === "canceled" ? (item.cancel_confirmed_on ?? todayIso) : null;
    for (const date of projectOccurrencesInMonth(item, year, month)) {
      if (until !== null && date >= until) continue;
      const existing = byDate.get(date);
      if (existing) existing.push(item);
      else byDate.set(date, [item]);
    }
  }

  const firstOfMonth = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < firstOfMonth.getDay(); i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(toLocalIsoDate(new Date(year, month - 1, d)));
  while (cells.length % 7 !== 0) cells.push(null);
  return { cells, byDate };
}

// Same 3-day "due soon" window the native bill notification already uses (App.tsx).
// A `next_date` is always today or later (the backend's `next_occurrence` rolls a lapsed anchor
// forward), so there is no "overdue" case; the calendar, which shows past days, rules those out itself.
export function isDueSoon(date: string, todayIso: string): boolean {
  const daysUntil = (new Date(date).getTime() - new Date(todayIso).getTime()) / (1000 * 60 * 60 * 24);
  return daysUntil <= 3;
}
