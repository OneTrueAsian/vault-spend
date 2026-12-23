import { toLocalIsoDate } from "../../../shared/lib/format";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { CalendarGrid } from "../../budgets/CalendarGrid";
import { calendarMonth } from "../../budgets/recurringFigures";
import type { CardModule } from "./types";

/** The Recurring page's Calendar view for today's month. */
export const billCalendarCard: CardModule = {
  id: "bill_calendar",
  render: (ctx) => {
    const items = ctx.recurring?.items ?? [];
    const today = new Date();
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Bill calendar</span>
        {items.length > 0 && <span className="field-hint">{today.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>}
      </div>
    );
    if (!items.length) return <>{head}<p className="empty-state">No recurring items yet.</p></>;

    const { cells, byDate } = calendarMonth(items, today.getFullYear(), today.getMonth() + 1);
    return (
      <>
        {head}
        <ScrollRegion className="report-card-scroll" label="Bill calendar">
          <CalendarGrid cells={cells} byDate={byDate} todayIso={toLocalIsoDate(today)} />
        </ScrollRegion>
      </>
    );
  },
  target: () => ({ page: "recurring", tab: "calendar" }),
};
