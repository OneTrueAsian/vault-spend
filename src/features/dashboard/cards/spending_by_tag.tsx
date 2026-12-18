import { monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { spendingByTag } from "../../reports/tagBreakdown";
import type { CardModule } from "./types";

/** Spending by tag over the saved Reports range, from the Dashboard's transactions via the page's own `spendingByTag`.
 * Summary is the 5 biggest tags; Full detail is every tag. Shares are of all tags, as on the page. */
export const spendingByTagCard: CardModule = {
  id: "spending_by_tag",
  render: (ctx, detail) => {
    const { from, to } = presetRange(ctx.reportsPreset, new Date());
    const months = monthKeys(from, to);
    const all = spendingByTag(ctx.transactions, { from, to });
    const total = all.reduce((s, r) => s + r.amount, 0);
    const shown = detail === "full" ? all : all.slice(0, 5);
    const table = (
      <table className="ledger">
        <thead>
          <tr><th>Name</th><th className="amount-col">Spent</th><th className="amount-col">Share</th></tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.tag} data-breakdown-row={r.tag}>
              <td>{r.tag}</td>
              <td className="amount-col">{ctx.formatAmount(r.amount.toFixed(2))}</td>
              <td className="amount-col">{total > 0 ? `${((r.amount / total) * 100).toFixed(0)}%` : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
    return (
      <>
        <div className="card-head">
          <span className="reports-section-title">Spending by tag</span>
          <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
        </div>
        {all.length === 0 ? (
          <p className="empty-state">No tags used in this range — add some from Transactions.</p>
        ) : detail === "full" ? (
          <ScrollRegion className="table-scroll report-card-scroll" label="Spending by tag, in full">{table}</ScrollRegion>
        ) : (
          table
        )}
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "people", preset: ctx.reportsPreset }),
};
