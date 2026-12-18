import { spendingByMember } from "../../../shared/lib/memberBreakdowns";
import { inMonthRange, monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import type { CardModule } from "./types";

/** Spending by person: the Reports page's by-member table over the saved Reports range, drawn from the Dashboard's
 * transactions (the same rows the page filters), so it needs no report load. The page shows nothing more, so no Full detail. */
export const spendingByMemberCard: CardModule = {
  id: "spending_by_member",
  render: (ctx) => {
    const { from, to } = presetRange(ctx.reportsPreset, new Date());
    const months = monthKeys(from, to);
    const rows = spendingByMember(ctx.transactions.filter((t) => inMonthRange(t.date, from, to))).sort((a, b) => b.amount - a.amount);
    const total = rows.reduce((s, r) => s + r.amount, 0);
    return (
      <>
        <div className="card-head">
          <span className="reports-section-title">Spending by person, over a period</span>
          <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
        </div>
        {rows.length === 0 ? (
          <p className="empty-state">
            {ctx.familyMembers.length === 0 ? "Add family members (Household) to see this." : "No spending attributed to a member in this range."}
          </p>
        ) : (
          <table className="ledger">
            <thead>
              <tr><th>Name</th><th className="amount-col">Spent</th><th className="amount-col">Share</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name} data-breakdown-row={r.name}>
                  <td className="member-name-cell">{r.name}</td>
                  <td className="amount-col">{ctx.formatAmount(r.amount.toFixed(2))}</td>
                  <td className="amount-col">{total > 0 ? `${((r.amount / total) * 100).toFixed(0)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "people", preset: ctx.reportsPreset }),
};
