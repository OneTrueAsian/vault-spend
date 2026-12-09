import { inMonthRange, monthEndDate, monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import { toLocalIsoDate } from "../../../shared/lib/format";
import { LineChart } from "../../../shared/ui/charts";
import { savingsRateByMonth } from "../../reports/savingsRate";
import { inProgressNote } from "../../reports/summaryFigures";
import type { CardModule } from "./types";

/** Savings rate by month over the saved Reports range, from the Dashboard's transactions via the page's own `savingsRateByMonth`.
 * The chart carries its own table of figures, so each month's rate is real text. */
export const savingsRateTrend: CardModule = {
  id: "savings_rate_trend",
  render: (ctx) => {
    const today = new Date();
    const { from, to } = presetRange(ctx.reportsPreset, today);
    const months = monthKeys(from, to);
    const inRange = ctx.transactions.filter((t) => inMonthRange(t.date, from, to));
    const points = savingsRateByMonth(inRange, ctx.accounts, months, toLocalIsoDate(today).slice(0, 7));
    const partial = points.length > 0 && points[points.length - 1].partial;
    const note = partial ? inProgressNote(monthEndDate(to), today) : null;
    return (
      <>
        <div className="card-head">
          <span className="reports-section-title">Savings rate trend</span>
          <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
        </div>
        {points.length === 0 ? (
          <p className="empty-state">No income or spending in this range, so there is no savings rate to show.</p>
        ) : (
          <>
            <LineChart points={points} height={180} formatValue={(v) => `${v.toFixed(0)}%`} caption="Savings rate by month" partialLast={partial} gapText="No income" />
            {note && <p className="modal-message-secondary">{note}</p>}
          </>
        )}
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "savings", preset: ctx.reportsPreset }),
};
