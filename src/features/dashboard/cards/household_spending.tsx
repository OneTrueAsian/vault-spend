import { householdPeople, personTotals, transactionsOfMonth } from "../../household/householdFigures";
import { MonthByPersonTable, SpendingByPerson } from "../../household/HouseholdTables";
import type { CardModule } from "./types";

/** The Household page's spending bars, one-off notes and Income and Spending table, for this month. It reads no budget
 * figures: they only ever name family members, so they add nobody. */
export const householdSpendingCard: CardModule = {
  id: "household_spending",
  render: (ctx) => {
    const now = new Date();
    const { monthLabel, year, month } = ctx.household
      ?? { monthLabel: now.toLocaleDateString("en-US", { month: "long", year: "numeric" }), year: now.getFullYear(), month: now.getMonth() + 1 };
    const inMonth = transactionsOfMonth(ctx.transactions, year, month);
    const people = householdPeople(ctx.familyMembers, inMonth, ctx.accounts, ctx.assets);
    return (
      <>
        <div className="card-head">
          <span className="reports-section-title">Spending by person</span>
        </div>
        <p className="modal-message-secondary">{monthLabel}, by category. The tick is what each person earned.</p>
        <SpendingByPerson people={people} monthTransactions={inMonth} allTransactions={ctx.transactions} accounts={ctx.accounts} />
        <div data-month-by-person>
          <MonthByPersonTable totals={personTotals(people, inMonth, ctx.accounts, ctx.assets)} monthLabel={monthLabel} />
        </div>
      </>
    );
  },
  target: () => ({ page: "household" }),
};
