import { buildCategoryTable, monthHeading, monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import type { CardModule } from "./types";

/** Categories by month: the Reports page's spending table, over the saved Reports range. */
export const categoriesByMonth: CardModule = {
  id: "categories_by_month",
  render: (ctx, detail) => {
    const { from, to } = presetRange(ctx.reportsPreset, new Date());
    const months = monthKeys(from, to);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Categories by month</span>
        <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const snapshot = ctx.reportSnapshot;
    if (!snapshot) {
      return message(ctx.reportSnapshotFailed ? "Couldn't load this. Open the full report to try again." : "Loading…");
    }
    const table = buildCategoryTable(snapshot.cells, months);
    if (table.rows.length === 0) return message("No spending in this range.");

    const money = (n: number) => ctx.formatAmount(n.toFixed(2));
    if (detail === "summary") {
      return (
        <>
          {head}
          <table className="ledger">
            <tbody>
              {table.rows.slice(0, 5).map((r) => (
                <tr key={r.category} data-card-category>
                  <td>{r.category}</td>
                  <td className="amount-col">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="report-table-foot">
                <td>Total</td>
                <td className="amount-col" data-card-grand-total>{money(table.grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </>
      );
    }

    const showYear = from.year !== to.year;
    return (
      <>
        {head}
        <ScrollRegion className="report-table-scroll report-card-scroll" label="Spending by category and month table">
          <table className={months.length > 6 ? "ledger report-table report-table-wide" : "ledger report-table"} data-card-detail>
            <thead>
              <tr>
                <th>Category</th>
                {months.map((m) => <th key={m} className="amount-col">{monthHeading(m, showYear)}</th>)}
                <th className="amount-col">Total</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.category}>
                  <td>{r.category}</td>
                  {r.byMonth.map((v, i) => (
                    <td key={months[i]} className="amount-col">{v > 0 ? money(v) : <span className="account-col">—</span>}</td>
                  ))}
                  <td className="amount-col report-table-total">{money(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="report-table-foot">
                <td>Total</td>
                {table.monthTotals.map((v, i) => <td key={months[i]} className="amount-col">{money(v)}</td>)}
                <td className="amount-col" data-card-grand-total>{money(table.grandTotal)}</td>
              </tr>
            </tfoot>
          </table>
        </ScrollRegion>
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "categories", preset: ctx.reportsPreset }),
};
