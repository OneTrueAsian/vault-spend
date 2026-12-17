import { portfolioTotals, priceFreshness } from "../../investments/investmentFigures";
import { STATS_GRID_STYLE } from "./statsGrid";
import type { CardModule } from "./types";

/** The Investments page's four portfolio figures, to read only, and how fresh the prices are. */
export const portfolioSummaryCard: CardModule = {
  id: "portfolio_summary",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Portfolio summary</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    if (data.holdings.length === 0) return message("No holdings yet.");
    const { totalValue, totalCost, totalGain, holdingsWithDayCount, totalDayGain, totalDayGainPct } = portfolioTotals(data.holdings);
    // The Dashboard's Investments tile counts these accounts and the holdings figures cannot.
    const leftOut = ctx.accounts.some(
      (a) => a.account_type === "investment" && parseFloat(a.current_balance) !== 0 && !data.holdings.some((h) => h.account_id === a.id),
    );

    return (
      <>
        {head}
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <div className="stat tint-accent">
            <span className="stat-value">{ctx.formatAmount(totalValue.toFixed(2))}</span>
            <span className="stat-label">Portfolio value</span>
          </div>
          <div className="stat tint-blue">
            <span className="stat-value">{ctx.formatAmount(totalCost.toFixed(2))}</span>
            <span className="stat-label">What you paid</span>
          </div>
          <div className="stat tint-purple">
            <span className={totalGain < 0 ? "stat-value report-over-budget" : "stat-value"}>
              {totalGain > 0 ? "+" : ""}
              {ctx.formatAmount(totalGain.toFixed(2))}
            </span>
            <span className="stat-label">Total gain/loss</span>
          </div>
          <div className="stat tint-teal">
            {holdingsWithDayCount > 0 ? (
              <span className={totalDayGain < 0 ? "stat-value report-over-budget" : "stat-value"}>
                {totalDayGain > 0 ? "+" : ""}
                {ctx.formatAmount(totalDayGain.toFixed(2))}
              </span>
            ) : (
              <span className="stat-value stat-value-muted">—</span>
            )}
            <span className="stat-label">Today's gain/loss</span>
            {holdingsWithDayCount > 0 && totalDayGainPct !== null && (
              <span className={totalDayGainPct >= 0 ? "stat-delta up" : "stat-delta down"}>
                {totalDayGainPct >= 0 ? "▲" : "▼"} {Math.abs(totalDayGainPct).toFixed(2)}%
              </span>
            )}
          </div>
        </div>
        {priceFreshness(data.holdings, data.livePrices).map((line) => <p className="modal-message-secondary" key={line}>{line}</p>)}
        {leftOut && <p className="modal-message-secondary">Accounts without holdings aren't included.</p>}
      </>
    );
  },
  target: () => ({ page: "investments", tab: "holdings" }),
};
