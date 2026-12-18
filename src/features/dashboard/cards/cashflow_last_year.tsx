import { BarChart } from "../../../shared/ui/charts";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { yearOverYearGroups } from "../../reports/cashFlowFigures";
import type { CardModule } from "./types";

/** The Cash Flow page's this year against last year, over its saved range. The bars draw a negative month the same way
 * as a positive one, so the card also writes each month's signed net. */
export const cashflowLastYear: CardModule = {
  id: "cashflow_last_year",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Net cash flow — this year vs. last year</span>
        {data && <span className="field-hint">Last {data.range} months</span>}
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.yoy) return message("Couldn't load this. Open the full report to try again.");
    if (!data?.yoy) return message("Loading…");
    const { barData, hasActivity } = yearOverYearGroups(data.yoy);
    if (!hasActivity) return message("No income or spending in this period.");

    return (
      <>
        {head}
        <BarChart data={barData} height={240} caption="Net cash flow by month, this year and last year" />
        <div className="chart-legend">
          <div className="chart-legend-item">
            <span className="chart-legend-swatch" style={{ background: "var(--positive)" }}></span>
            This year
          </div>
          <div className="chart-legend-item">
            <span className="chart-legend-swatch" style={{ background: "var(--accent)" }}></span>
            Last year
          </div>
        </div>
        <ScrollRegion className="table-scroll report-card-scroll" label="Net cash flow by month">
          <table className="ledger">
            <thead>
              <tr>
                <th>Month</th>
                <th className="amount-col">This year</th>
                <th className="amount-col">Last year</th>
              </tr>
            </thead>
            <tbody>
              {barData.map((month) => (
                <tr key={month.label}>
                  <td>{month.label}</td>
                  {month.values.map(({ name, value }) => (
                    <td key={name} className={value < 0 ? "amount-col report-over-budget" : "amount-col"}>{ctx.formatAmount(value.toFixed(2))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "last-year" }),
};
