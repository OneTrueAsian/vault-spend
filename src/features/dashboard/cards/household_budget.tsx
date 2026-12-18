import { budgetByPerson, householdPeople, transactionsOfMonth } from "../../household/householdFigures";
import { BudgetByPersonTable } from "../../household/HouseholdTables";
import type { CardContext, CardModule } from "./types";

function body(ctx: CardContext) {
  const empty = <p className="empty-state">No budgeted spending yet this month.</p>;
  if (!ctx.household) return empty;
  const { year, month, memberActuals, failed } = ctx.household;
  // A failed re-read keeps the old figures, so it is checked first.
  if (failed) return <p className="empty-state">Couldn't read this month's budget.</p>;
  if (!memberActuals) return <p className="empty-state">Loading…</p>;
  const categories = budgetByPerson(memberActuals);
  if (categories.length === 0) return empty;
  const people = householdPeople(ctx.familyMembers, transactionsOfMonth(ctx.transactions, year, month), ctx.accounts, ctx.assets, memberActuals);
  return (
    <div data-budget-by-person>
      <BudgetByPersonTable people={people} categories={categories} />
    </div>
  );
}

/** The Household page's "Budget by person" for this month. */
export const householdBudgetCard: CardModule = {
  id: "household_budget",
  render: (ctx) => (
    <>
      <div className="card-head">
        <span className="reports-section-title">Budget by person{ctx.household ? `, ${ctx.household.monthLabel}` : ""}</span>
      </div>
      <p className="modal-message-secondary">Each person's share of what's already been spent against the shared budget.</p>
      {body(ctx)}
    </>
  ),
  target: () => ({ page: "household" }),
};
