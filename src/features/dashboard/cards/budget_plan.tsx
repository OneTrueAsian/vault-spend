import { budgetAllocation, effectiveBudget } from "../../../shared/lib/budgetPlan";
import { formatAmount } from "../../../shared/lib/format";
import { sumMoney } from "../../../shared/lib/money";
import { allocationSentence, planBarRows, planTotals } from "../../budgets/budgetSummary";
import { PlanBars } from "../../budgets/PlanBars";
import type { CardModule } from "./types";

/** The Budget page's "Spending against the plan" for this month. Full detail lists every category and the income line. */
export const budgetPlanCard: CardModule = {
  id: "budget_plan",
  render: (ctx, detail) => {
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Spending against the plan</span>
      </div>
    );
    if (!ctx.budget?.lines.length) return <>{head}<p className="empty-state">No budget lines yet.</p></>;

    const { monthLabel, lines } = ctx.budget;
    const full = detail === "full";
    const plan = planBarRows(lines, full ? Infinity : undefined);
    const { budgeted, spent, remaining } = planTotals(lines);
    const income = full ? lines.filter((line) => line.budget_group === "income") : [];
    const allocation = budgetAllocation(lines);

    return (
      <>
        {head}
        {/* dashboard-spending: the same bars as "Spending so far", which restack in a narrow card. */}
        <div className="dashboard-spending">
          <p className="modal-message-secondary dashboard-spending-sub">{monthLabel}</p>
          {plan.rows.length > 0 ? (
            <>
              <p className="account-col dashboard-spending-sub" data-plan-total>
                {formatAmount(spent.toFixed(2))} of {formatAmount(budgeted.toFixed(2))} planned,{" "}
                {remaining < 0 ? (
                  <b className="report-over-budget">{formatAmount(Math.abs(remaining).toFixed(2))} over</b>
                ) : (
                  `${formatAmount(remaining.toFixed(2))} left`
                )}
              </p>
              <PlanBars plan={plan} />
            </>
          ) : (
            <p className="empty-state">Nothing is planned for spending in {monthLabel} yet.</p>
          )}
          {income.length > 0 && (
            <p className="modal-message-secondary dashboard-spending-big" data-budget-income-line>
              Income so far is {formatAmount(sumMoney(income.map((line) => line.actual)))} of{" "}
              {formatAmount(sumMoney(income.map((line) => effectiveBudget(line))))} planned.
              {allocation && (
                <>
                  {" "}
                  <span className={`budget-allocation-${allocation.status}`} data-allocation={allocation.status}>{allocationSentence(allocation)}</span>
                </>
              )}
            </p>
          )}
        </div>
      </>
    );
  },
  target: () => ({ page: "budget" }),
};
