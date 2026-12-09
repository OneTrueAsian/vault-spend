import { monthEndDate, monthStartDate, type YearMonth } from "../../shared/lib/reportRange";
import type { DailyAmount } from "../../shared/ui/heatmap";

/** The days the daily-spending heatmap covers: the first day of the range's first month up to the end of its last,
 * but never past today, since a range ending this month would otherwise pad out days that have not happened yet. */
export function heatmapRange(from: YearMonth, to: YearMonth, todayIso: string): { from: string; to: string } {
  return { from: monthStartDate(from), to: [monthEndDate(to), todayIso].sort()[0] };
}

/** Total spent, days with spending and the busiest day over `from`..`to` (inclusive "YYYY-MM-DD"). When two days
 * tie the earlier one is the busiest, so the answer never depends on the order the days arrive in. */
export function dailySpendSummary(daily: DailyAmount[], from: string, to: string): { total: number; days: number; busiest: DailyAmount | null } {
  let total = 0;
  let days = 0;
  let busiest: DailyAmount | null = null;
  for (const d of daily) {
    if (d.date < from || d.date > to || d.amount <= 0) continue;
    total += d.amount;
    days += 1;
    if (!busiest || d.amount > busiest.amount || (d.amount === busiest.amount && d.date < busiest.date)) busiest = d;
  }
  return { total, days, busiest };
}
