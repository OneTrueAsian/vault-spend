import { STATS_GRID_STYLE } from "./statsGrid";
import { buildCategoryTable, monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import { buildSankeyData } from "../../../shared/lib/sankey";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { summaryFigures } from "../../reports/summaryFigures";
import type { CardModule } from "./types";

/** Where income went: the Reports page's income-to-spending flow, as figures, over the saved Reports range. */
export const incomeFlow: CardModule = {
  id: "income_flow",
  render: (ctx, detail) => {
    const { from, to } = presetRange(ctx.reportsPreset, new Date());
    const months = monthKeys(from, to);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Where income went</span>
        <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const snapshot = ctx.reportSnapshot;
    if (!snapshot) {
      return message(ctx.reportSnapshotFailed ? "Couldn't load this. Open the full report to try again." : "Loading…");
    }
    // The same numbers as the page's Sankey: income from the flow totals, everything else from the category table.
    const { income } = summaryFigures(snapshot.flow);
    const rows = buildCategoryTable(snapshot.cells, months).rows;
    const data = buildSankeyData(income, rows.map((r) => ({ label: r.category, amount: r.total })));
    if (data.nodes.length === 0) return message("No income or spending in this range.");

    const money = (n: number) => ctx.formatAmount(n.toFixed(2));
    const short = data.leftover < 0;
    return (
      <>
        {head}
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <div className="stat tint-blue">
            <span className="stat-value" data-flow-income>{money(income)}</span>
            <span className="stat-label">Income</span>
          </div>
          <div className="stat tint-red">
            <span className="stat-value" data-flow-spending>{money(data.totalSpending)}</span>
            <span className="stat-label">Spent on categories</span>
          </div>
          <div className="stat tint-accent">
            <span className={short ? "stat-value report-over-budget" : "stat-value"} data-flow-leftover>{money(Math.abs(data.leftover))}</span>
            <span className="stat-label" data-flow-leftover-label>{short ? "Short by" : "Left over"}</span>
          </div>
        </div>
        {detail === "full" ? (
          <ScrollRegion className="table-scroll report-card-scroll" label="Where income went, in full">
            <table className="ledger" data-flow-all>
              <thead>
                <tr><th>Category</th><th className="amount-col">Amount</th></tr>
              </thead>
              <tbody>
                {data.nodes.filter((n) => n.id.startsWith("cat:") || n.id === "other").map((n) => (
                  <tr key={n.id}>
                    <td>{n.label}</td>
                    <td className="amount-col">{money(n.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <table className="ledger">
            <caption className="field-hint">Biggest categories</caption>
            <tbody>
              {rows.filter((r) => r.total > 0).slice(0, 3).map((r) => (
                <tr key={r.category} data-flow-category>
                  <td>{r.category}</td>
                  <td className="amount-col">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "income", preset: ctx.reportsPreset }),
};
