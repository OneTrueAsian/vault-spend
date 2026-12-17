import { formatAmount } from "../../shared/lib/format";
import type { Recurring } from "../../shared/lib/types";
import { fmtMoneyShort } from "../../shared/ui/charts";
import { isDueSoon } from "./recurringFigures";

/** The month grid of the Recurring page's Calendar view and the Dashboard's "Bill calendar" card. */
export function CalendarGrid({
  cells,
  byDate,
  todayIso,
  withTitles,
}: {
  cells: (string | null)[];
  byDate: Map<string, Recurring[]>;
  todayIso: string;
  /** The page's hover text. The card has none: it would hold an amount. */
  withTitles?: boolean;
}) {
  return (
    <div className="cal-grid">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => (
        <div key={label} className="cal-weekday">
          {label}
        </div>
      ))}
      {cells.map((date, i) => {
        if (!date) return <div key={i} className="cal-day cal-day-empty" />;
        const items = byDate.get(date) ?? [];
        return (
          <div key={date} className={date === todayIso ? "cal-day cal-day-today" : "cal-day"}>
            <span className="cal-day-num">{Number(date.slice(-2))}</span>
            {items.map((item, j) => (
              <div
                key={`${item.id}-${j}`}
                // `isDueSoon` also holds for past dates, which the calendar shows and must never
                // read as "coming up soon."
                className={date >= todayIso && isDueSoon(date, todayIso) ? "cal-item cal-item-due-soon" : "cal-item"}
                title={withTitles ? `${item.merchant} — ${formatAmount(item.amount)}` : undefined}
              >
                <span className="cal-item-merchant">{item.merchant}</span>
                <span className="cal-item-amount">{fmtMoneyShort(parseFloat(item.amount))}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
