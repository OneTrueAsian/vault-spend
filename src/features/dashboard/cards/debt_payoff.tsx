import { owedAmount } from "../../../shared/lib/accountGroups";
import { formatDisplayDate } from "../../../shared/lib/format";
import { monthName } from "../../reports/cashFlowFigures";
import { DEBT_STRATEGY_OPTIONS, debtPlanStatus, includedDebts } from "../../reports/debtPlan";
import type { CardContext, CardModule } from "./types";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";

const NEVER = "Never at this payment level";

/** What goes under the balances: the plan, or why there is none. */
function payoffPlan(ctx: CardContext, detail: CardDetail) {
  const data = ctx.cashFlowCards;
  const message = (text: string) => <p className="empty-state">{text}</p>;
  if (!data) return message("Loading…");
  if (data.failed.debtPlan) return message("Could not work out a payoff plan. Check your figures in the planner.");
  if (debtPlanStatus(ctx.accounts, data.debt) === "needs_minimums") return message("Add minimum payments to see your debt-free date.");
  const plan = data.debtPlan;
  if (!plan) return message("Loading…");

  // The plan is over when its last debt is: the latest of the payoff dates.
  const last = plan.per_account.map((l) => l.payoff_date ?? "").sort().pop();
  const [year, month] = (last ?? "").split("-").map(Number);
  const headline =
    plan.total_months === null
      ? NEVER
      : `Debt-free in ${plan.total_months} month${plan.total_months === 1 ? "" : "s"}${last ? ` (${monthName(year, month, "long")} ${year})` : ""}`;

  return (
    <>
      <p className="forecast-lowest">
        <strong>{headline}</strong>
      </p>
      <p className="forecast-lowest">
        Total interest: <strong>{ctx.formatAmount(plan.total_interest_paid)}</strong>
      </p>
      <p className="chart-hint">
        {DEBT_STRATEGY_OPTIONS.find((o) => o.value === data.debt.strategy)?.label}, {ctx.formatAmount(data.debt.extraPayment.trim() || "0")} extra a month, using your
        saved minimum payments.
      </p>
      {detail === "full" && (
        <table className="ledger">
          <thead>
            <tr>
              <th>Debt</th>
              <th>Payoff date</th>
              <th className="amount-col">Interest paid</th>
            </tr>
          </thead>
          <tbody>
            {plan.per_account.map((l) => (
              <tr key={l.account_id}>
                <td>{l.account_name}</td>
                <td>{l.payoff_date ? formatDisplayDate(l.payoff_date) : NEVER}</td>
                <td className="amount-col">{ctx.formatAmount(l.total_interest_paid)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** What is owed, and when the Cash Flow page's planner says it will be paid off. */
export const debtPayoffCard: CardModule = {
  id: "debt_payoff",
  render: (ctx, detail) => {
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Debt payoff planner</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const debts = includedDebts(ctx.accounts);
    if (debts.length === 0) {
      // Neither answer depends on the saved amounts.
      const status = debtPlanStatus(ctx.accounts, { strategy: "", extraPayment: "", minimums: {} });
      return message(status === "all_excluded" ? "All your debts are left out of the payoff plan." : "No debt to pay off — nice.");
    }
    const totalOwed = debts.reduce((s, a) => s + owedAmount(a), 0);

    return (
      <>
        {head}
        <table className="ledger">
          <thead>
            <tr>
              <th>Debt</th>
              <th className="amount-col">Balance</th>
            </tr>
          </thead>
          <tbody>
            {debts.map((a) => (
              <tr key={a.id}>
                <td>{a.name}</td>
                <td className="amount-col">{ctx.formatAmount(owedAmount(a).toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="modal-message-secondary" style={{ marginTop: 8 }}>
          {ctx.formatAmount(totalOwed.toFixed(2))} total across {debts.length} debt
          {debts.length === 1 ? "" : "s"}.
        </p>
        {payoffPlan(ctx, detail)}
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "debt" }),
};
