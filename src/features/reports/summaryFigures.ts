import { formatDisplayDate, toLocalIsoDate } from "../../shared/lib/format";

/** The four figures of the Reports summary strip (and the Dashboard's matching card), from the report's flow totals. */
export function summaryFigures(flow: { total_income: string; total_expense: string }): { income: number; spending: number; net: number; savingsRate: number | null } {
  const income = parseFloat(flow.total_income);
  const spending = parseFloat(flow.total_expense);
  const net = income - spending;
  return { income, spending, net, savingsRate: income > 0 ? (net / income) * 100 : null };
}

/** The "still in progress" note for a range ending on `rangeEnd` ("YYYY-MM-DD", the last day of its final month); null when that month is over. */
export function inProgressNote(rangeEnd: string, today: Date): string | null {
  // The report queries whole months, including any entries dated later this month.
  return rangeEnd.slice(0, 7) === toLocalIsoDate(today).slice(0, 7)
    ? `${today.toLocaleDateString("en-US", { month: "long" })} is still in progress. Totals include entries dated through ${formatDisplayDate(rangeEnd, today)}.`
    : null;
}
