import { inMonthRange, type YearMonth } from "../../shared/lib/reportRange";
import type { Transaction } from "../../shared/lib/types";

/** Spending per tag over a month range, biggest first: the rules the Reports page's "Spending by tag" table has always used.
 * Outflows only; a transfer's outflow counts; a transaction with several tags counts in full under each tag. */
export function spendingByTag(transactions: Transaction[], range: { from: YearMonth; to: YearMonth }): { tag: string; amount: number }[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (!inMonthRange(t.date, range.from, range.to)) continue;
    const amount = parseFloat(t.amount);
    if (amount >= 0) continue;
    for (const tag of t.tags) totals.set(tag, (totals.get(tag) ?? 0) + Math.abs(amount));
  }
  return Array.from(totals, ([tag, amount]) => ({ tag, amount })).sort((a, b) => b.amount - a.amount);
}
