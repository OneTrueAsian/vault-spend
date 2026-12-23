import { formatFullDate, shortMonthDay } from "../../../shared/lib/format";
import { LineChart } from "../../../shared/ui/charts";
import { historyPendingText } from "../../investments/investmentFigures";
import type { CardModule } from "./types";

/** The Investments page's "Portfolio value over time", with the dates it covers written out: the axis has no years. */
export const portfolioHistoryCard: CardModule = {
  id: "portfolio_history",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Portfolio value over time</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    // Old snapshots outlive the last holding, and would chart a portfolio that is gone.
    if (data.holdings.length === 0) return message("No holdings yet.");
    const { history } = data;
    if (history.length < 2) {
      return <>{head}<p className="modal-message-secondary">{historyPendingText(history, ctx.formatAmount)}</p></>;
    }

    return (
      <>
        {head}
        {/* Three labels stay apart at the narrowest Size for any number of days; four collide from 14 days. */}
        <LineChart points={history.map((p) => ({ label: shortMonthDay(p.date), value: parseFloat(p.value) }))} height={160} maxLabels={3} caption="Portfolio value over time" />
        <p className="modal-message-secondary">{formatFullDate(history[0].date)} to {formatFullDate(history[history.length - 1].date)}</p>
      </>
    );
  },
  target: () => ({ page: "investments", tab: "holdings" }),
};
