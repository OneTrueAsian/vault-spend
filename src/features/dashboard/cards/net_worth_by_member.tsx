import { netWorthByMember } from "../../../shared/lib/memberBreakdowns";
import type { CardModule } from "./types";

/** Net worth by person: the same figures as the Reports page's table (`netWorthByMember`), but money with no owner
 * reads "Shared" here; the page and Household keep "Unassigned". It has no range, and the page shows nothing more. */
export const netWorthByMemberCard: CardModule = {
  id: "net_worth_by_member",
  render: (ctx) => {
    const rows = netWorthByMember(ctx.accounts, ctx.assets);
    return (
      <>
        <div className="card-head">
          <span className="reports-section-title">Net worth by person</span>
        </div>
        {ctx.familyMembers.length > 0 ? (
          <table className="ledger">
            <thead>
              <tr><th>Member</th><th className="amount-col">Net Worth</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.name}>
                  <td className="member-name-cell">{row.name === "Unassigned" ? "Shared" : row.name}</td>
                  <td className="amount-col">{ctx.formatAmount(row.amount.toFixed(2))}</td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={2} className="empty-state">Nothing to show yet.</td></tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="empty-state">Add a family member from the Household tab to see this breakdown.</p>
        )}
      </>
    );
  },
  target: () => ({ page: "reports", tab: "people" }),
};
