import { RecurringTotalTiles } from "../../budgets/RecurringTotalTiles";
import { STATS_GRID_STYLE } from "./statsGrid";
import type { CardModule } from "./types";

/** The Recurring page's bills and income totals, each a month and a year. */
export const recurringTotalsCard: CardModule = {
  id: "recurring_totals",
  render: (ctx) => (
    <>
      <div className="card-head">
        <span className="reports-section-title">Bills and income totals</span>
      </div>
      {ctx.recurring?.items.length ? (
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <RecurringTotalTiles totals={ctx.recurring.totals} />
        </div>
      ) : (
        <p className="empty-state">No recurring items yet.</p>
      )}
    </>
  ),
  target: () => ({ page: "recurring" }),
};
