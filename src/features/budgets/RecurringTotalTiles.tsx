import { formatAmount } from "../../shared/lib/format";
import type { RecurringTotals } from "../../shared/lib/types";

/** The bills and income totals, each a month in large text with its year as small text underneath. */
export function RecurringTotalTiles({ totals }: { totals: RecurringTotals }) {
  return (
    <>
      <div className="stat tint-neutral">
        <span className="stat-label">Bills</span>
        <span className="stat-value">
          {formatAmount(totals.monthly_expense)}
          <span className="stat-value-unit"> a month</span>
        </span>
        <span className="stat-sub">{formatAmount(totals.annual_expense)} a year</span>
      </div>
      <div className="stat tint-neutral">
        <span className="stat-label">Income</span>
        <span className="stat-value">
          {formatAmount(totals.monthly_income)}
          <span className="stat-value-unit"> a month</span>
        </span>
        <span className="stat-sub">{formatAmount(totals.annual_income)} a year · estimate</span>
      </div>
    </>
  );
}
