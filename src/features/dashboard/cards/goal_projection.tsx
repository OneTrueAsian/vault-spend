import { LineChart } from "../../../shared/ui/charts";
import { goalFigures, portfolioTotals } from "../../investments/investmentFigures";
import { STATS_GRID_STYLE } from "./statsGrid";
import type { CardModule } from "./types";

/** The Investments page's goal projection, to read only, with the saved figures it assumes written underneath. */
export const goalProjectionCard: CardModule = {
  id: "goal_projection",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Goal projection</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    const typed = data.goal.startingBalance !== null;
    const noHoldings = data.holdings.length === 0;
    const { start, monthly, returnPct, years, points, final, contributed, growth } = goalFigures(data.goal, portfolioTotals(data.holdings).totalValue);
    if (noHoldings && start === 0 && monthly === 0) return message("Set your figures in the Growth calculator.");

    const money = (n: number) => ctx.formatAmount(n.toFixed(2));
    // With no holdings there is no portfolio value to name, and $0.00 would read as one.
    // The page reads a blank or unreadable box as zero, which nobody typed.
    const source = Number.isNaN(parseFloat(data.goal.startingBalance ?? "")) ? "the starting balance box is empty or not a number" : "one you typed";
    const startText = typed
      ? `${money(start)} (${source})`
      : noHoldings ? "none, as you have no holdings yet" : `${money(start)} (your portfolio's value)`;

    return (
      <>
        {head}
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <div className="stat tint-purple">
            <span className="stat-value">{money(final)}</span>
            <span className="stat-label">Projected in {years} years</span>
          </div>
          <div className="stat tint-blue">
            <span className="stat-value">{money(contributed)}</span>
            <span className="stat-label">Total contributed</span>
          </div>
          <div className="stat tint-teal">
            <span className="stat-value">{money(growth)}</span>
            <span className="stat-label">Projected growth</span>
          </div>
        </div>
        <LineChart points={points.map((p) => ({ label: `Yr ${p.year}`, value: p.balance }))} height={160} maxLabels={6} caption="Projected balance by year" />
        <p className="modal-message-secondary">Starting balance: {startText}</p>
        <p className="modal-message-secondary">Added each month: {money(monthly)}</p>
        <p className="modal-message-secondary">Yearly return: {returnPct}%</p>
        <p className="modal-message-secondary">Years: {years}</p>
      </>
    );
  },
  target: () => ({ page: "investments", tab: "growth" }),
};
