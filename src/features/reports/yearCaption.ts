import { formatDisplayDate } from "../../shared/lib/format";
import { monthEndDate, monthStartDate, type YearMonth } from "../../shared/lib/reportRange";

/** The "Jun 1 – Nov 30" caption under a Year by year row when `year` is only partly inside the range (or its last month is
 * still in progress); null for a whole calendar year. Shared by the Reports page and the Dashboard card. */
export function yearCaption(year: number, from: YearMonth, to: YearMonth, inProgress: boolean): string | null {
  const startMonth = year === from.year ? from.month : 1;
  const endMonth = year === to.year ? to.month : 12;
  const partialYear = startMonth !== 1 || endMonth !== 12 || (inProgress && year === to.year);
  if (!partialYear) return null;
  const reference = new Date(year, 0, 1);
  return `${formatDisplayDate(monthStartDate({ year, month: startMonth }), reference)} – ${formatDisplayDate(monthEndDate({ year, month: endMonth }), reference)}`;
}
