import { CategoryBars } from "../../shared/ui/CategoryBars";
import { CategoryIcon } from "../../shared/ui/icons";
import { formatAmount } from "../../shared/lib/format";
import type { planBarRows } from "./budgetSummary";

/** The bars of "Spending against the plan" and the line counting the categories left out, for the Budget page and its card. */
export function PlanBars({ plan, onSelect }: { plan: ReturnType<typeof planBarRows>; onSelect?: (category: string) => void }) {
  return (
    <>
      <CategoryBars
        rows={plan.rows.map((r) => ({
          key: r.category,
          label: r.category,
          icon: <CategoryIcon category={r.category} className="category-legend-icon" />,
          amount: r.spent,
          plan: r.plan,
          note:
            r.over > 0 ? (
              <>
                <span aria-hidden="true">!</span> {formatAmount(r.over.toFixed(2))} over
              </>
            ) : (
              `${formatAmount(Math.max(0, r.plan - r.spent).toFixed(2))} left`
            ),
          noteTone: r.over > 0 ? "bad" : undefined,
        }))}
        caption="Spending so far by category against each plan, overspending first"
        onSelect={onSelect}
      />
      {plan.more && (
        <p className="modal-message-secondary budget-plan-more" data-plan-more>
          {plan.more.count} more {plan.more.count === 1 ? "category" : "categories"}: {formatAmount(plan.more.spent.toFixed(2))} spent of{" "}
          {formatAmount(plan.more.plan.toFixed(2))} planned.
        </p>
      )}
    </>
  );
}
