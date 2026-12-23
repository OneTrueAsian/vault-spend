import { StackedRows } from "../../../shared/ui/StackedRows";
import { monthName, sixMonthRows } from "../../reports/cashFlowFigures";
import type { CardModule } from "./types";

/** The Cash Flow page's Six months at a glance. */
export const sixMonths: CardModule = {
  id: "six_months",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Six months at a glance</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.sixMonths) return message("Couldn't load this. Open the full report to try again.");
    const snapshot = data?.sixMonths;
    if (!snapshot) return message("Loading…");

    return (
      <>
        {head}
        <p className="cashflow-six-months-sub">
          Each row is a month's spending; the tick is what came in. {monthName(snapshot.toYear, snapshot.toMonth, "long")} isn't over yet.
        </p>
        <StackedRows
          rows={sixMonthRows(snapshot)}
          caption="Spending by category in each of the last six months, with what came in marked"
          tickLabel="What came in"
          emptyText="No income or spending in the last six months yet."
          format={(amount) => ctx.formatAmount(amount.toFixed(2))}
          valuesToggle
        />
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "by-month" }),
};
