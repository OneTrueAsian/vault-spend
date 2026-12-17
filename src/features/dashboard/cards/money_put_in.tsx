import { toLocalIsoDate } from "../../../shared/lib/format";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { useTodaysDollars } from "../../investments/AccumulationSection";
import { accumulationRows } from "../../investments/investmentFigures";
import { STATS_GRID_STYLE } from "./statsGrid";
import type { CardContext, CardModule } from "./types";

/** A component, for the today's dollars switch: the card follows the Investments page's saved choice. */
function MoneyPutIn({ ctx, detail }: { ctx: CardContext; detail: CardDetail }) {
  const [todaysDollars] = useTodaysDollars();
  const data = ctx.investmentCards;
  const head = (
    <div className="card-head">
      <span className="reports-section-title">Accumulation &amp; projection</span>
    </div>
  );
  const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

  if (!data) return message("Loading…");
  if (!ctx.accounts.some((a) => a.account_type === "investment")) {
    return message("No investment accounts yet. Add one on Accounts to see what you've put in and where it could grow.");
  }
  // Before the figures: older ones may still be held after a failed read.
  if (data.moneyPutInFailed) return message("Couldn't load this. Open the full report to try again.");
  if (!data.moneyPutIn) return message("Loading…");
  const { accumulations, inflationPct } = data.moneyPutIn;
  const figures = accumulationRows(ctx.accounts, accumulations, inflationPct, todaysDollars, toLocalIsoDate());
  if (figures.rows.length === 0) return message("Nothing to show for your investment accounts yet.");

  const money = (n: number) => ctx.formatAmount(n.toFixed(2));
  const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
  const amountClass = (n: number) => (n < 0 ? "amount-col report-over-budget" : "amount-col");
  const notes = (
    <>
      <p className="modal-message-secondary">{figures.note}</p>
      <p className="field-hint">Projected figures use each account's saved plan.</p>
    </>
  );

  if (detail === "full") {
    return (
      <>
        {head}
        <ScrollRegion className="table-scroll report-card-scroll" label="Accumulation and projection by account">
          <table className="ledger">
            <thead>
              <tr>
                <th>Account</th>
                <th className="amount-col">Cash invested</th>
                <th className="amount-col">Worth now</th>
                <th className="amount-col">Growth</th>
                <th className="amount-col">Monthly</th>
                <th className="amount-col">Projected</th>
              </tr>
            </thead>
            <tbody>
              {figures.rows.map(({ account, summary, projectedDate }) => (
                <tr key={account.id}>
                  <td>{account.name}</td>
                  <td className="amount-col">{money(summary.netInvested)}</td>
                  <td className="amount-col">{money(summary.worthNow)}</td>
                  <td className={amountClass(summary.growth)}>{signed(summary.growth)}</td>
                  <td className="amount-col">{summary.monthlySource === "none" ? <span className="account-col">—</span> : money(summary.monthly)}</td>
                  <td className="amount-col">
                    {summary.projectedFinal !== null ? (
                      <>
                        {money(summary.projectedFinal)}
                        <br />
                        <span className="account-col">{projectedDate}</span>
                      </>
                    ) : (
                      <span className="account-col">{summary.status === "passed" ? "Date passed" : "No date set"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="report-table-foot">
                <td>Total</td>
                <td className="amount-col">{money(figures.invested)}</td>
                <td className="amount-col">{money(figures.worth)}</td>
                <td className={amountClass(figures.growth)}>{signed(figures.growth)}</td>
                <td className="amount-col">{money(figures.monthly)}</td>
                <td className="amount-col">
                  {figures.projected !== null ? (
                    <>
                      {money(figures.projected)}
                      <span className="account-col money-in-caption">{figures.caption}</span>
                    </>
                  ) : (
                    <span className="account-col">—</span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </ScrollRegion>
        {notes}
      </>
    );
  }

  return (
    <>
      {head}
      <div className="stats card-stats" style={STATS_GRID_STYLE}>
        <div className="stat tint-blue">
          <span className="stat-value">{money(figures.invested)}</span>
          <span className="stat-label">Cash invested</span>
        </div>
        <div className="stat tint-accent">
          <span className="stat-value">{money(figures.worth)}</span>
          <span className="stat-label">Worth now</span>
        </div>
        <div className="stat tint-teal">
          <span className={figures.growth < 0 ? "stat-value report-over-budget" : "stat-value"}>{signed(figures.growth)}</span>
          <span className="stat-label">Growth</span>
        </div>
        <div className="stat tint-neutral">
          <span className="stat-value">{money(figures.monthly)}</span>
          <span className="stat-label">Monthly</span>
        </div>
        <div className="stat tint-purple">
          <span className={figures.projected === null ? "stat-value stat-value-muted" : "stat-value"}>{figures.projected === null ? "—" : money(figures.projected)}</span>
          <span className="stat-label">Projected</span>
          {figures.projected !== null && <span className="stat-delta">{figures.caption}</span>}
        </div>
      </div>
      {notes}
    </>
  );
}

/** The Investments page's "Accumulation & projection", to read only: its totals, or in full its table per account. */
export const moneyPutInCard: CardModule = {
  id: "money_put_in",
  render: (ctx, detail) => <MoneyPutIn ctx={ctx} detail={detail} />,
  target: () => ({ page: "investments", tab: "money-in" }),
};
