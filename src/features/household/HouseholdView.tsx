import "./HouseholdCards.css";
import { MonthField } from "../../shared/ui/MonthField";
import { PeopleCard } from "./PeopleCard";
import type { Account, Asset, FamilyMember, MemberBudgetActual, Transaction } from "../../shared/lib/types";
import { formatAmount } from "../../shared/lib/format";
import { HelpLink } from "../../shared/ui/HelpLink";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { budgetByPerson, householdPeople, personTotals, transactionsOfMonth } from "./householdFigures";
import { BudgetByPersonTable, MonthByPersonTable, SpendingByPerson } from "./HouseholdTables";
import type { Tab } from "../../shared/native/appTypes";

/** A per-family-member cut of Budget and Cash Flow — built entirely on the
 * member tagging that's already threaded through accounts, transactions,
 * buckets, and recurring items elsewhere in the app. Deliberately scoped
 * to Budget + Cash Flow only: Buckets already show `member_name` on their
 * own cards, and this view must not blend "recurring monthly obligations"
 * with "sinking fund contributions" into one combined total, since a
 * household could plausibly track the same real obligation both ways
 * (e.g. a recurring "Car Insurance" line *and* a sinking-fund bucket
 * toward the same premium) — summing them would risk double-counting. */
export function HouseholdView({
  transactions,
  accounts,
  assets,
  familyMembers,
  memberBudgetActuals,
  budgetReadReady = true,
  monthLabel,
  year,
  month,
  onPrevMonth,
  onNextMonth,
  onManageMembers,
  onRenameMember,
  onRemoveMember,
  onSetYear,
  onSetMonth,
  onOpenHelp,
  layoutWidgets,
  onPinWidget,
}: {
  transactions: Transaction[];
  accounts: Account[];
  assets: Asset[];
  familyMembers: FamilyMember[];
  memberBudgetActuals: MemberBudgetActual[];
  budgetReadReady?: boolean;
  monthLabel: string;
  /** Same year/month `monthLabel` and `memberBudgetActuals` are already
   * scoped to (the Budget tab's own month cursor) — used to scope the
   * spending/income cards below to the same month, so this page doesn't
   * mix an all-time figure against a monthly one on the same screen. */
  year: number;
  month: number;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  /** Opens the same "Manage family members" dialog the Transactions tab's
   * "⋯" menu does, so the empty state below is one click from fixed
   * instead of a scavenger hunt through another tab. */
  onManageMembers: () => void;
  onRenameMember: (id: number, name: string) => void;
  onRemoveMember: (id: number) => void;
  onSetYear: (year: number) => void;
  onSetMonth: (month: number) => void;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  /** The Dashboard's cards, so a pinned section says so. */
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
}) {
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  const transactionsThisMonth = transactionsOfMonth(transactions, year, month);
  const people = householdPeople(familyMembers, transactionsThisMonth, accounts, assets, memberBudgetActuals);
  const totals = personTotals(people, transactionsThisMonth, accounts, assets);
  const categories = budgetByPerson(memberBudgetActuals);
  const pinRow = (widgetId: WidgetId, cardName: string) => (
    <div className="no-print" data-pin-row={widgetId} style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
      <span className="no-print">
        <span className="account-col" style={{ marginRight: 10 }}>{cardName}</span>
        <PinToDashboardButton widgetId={widgetId} layoutWidgets={layoutWidgets} onPin={onPinWidget} />
      </span>
    </div>
  );

  return (
    <div className="reports-view household-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title">Household</h1>
            {onOpenHelp && <HelpLink tab="household" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">{monthLabel}, by family member.</p>
        </div>
        <div className="page-actions">
          <div className="month-nav">
            <button type="button" className="modal-secondary" onClick={onPrevMonth} aria-label="Previous month">
              ‹
            </button>
            <MonthField aria-label="Household month" value={monthKey} onChange={value => {
              if (!value) return;
              const [selectedYear, selectedMonth] = value.split("-").map(Number);
              onSetYear(selectedYear);
              onSetMonth(selectedMonth);
            }} />
            <button type="button" className="modal-secondary" onClick={onNextMonth} aria-label="Next month">
              ›
            </button>
          </div>
          {familyMembers.length > 0 && <button type="button" onClick={onManageMembers}>Add person</button>}
        </div>
      </div>

      <div className="card">
        <h2 className="reports-section-title">Spending by person</h2>
        <p className="modal-message-secondary">{monthLabel}, by category. The tick is what each person earned.</p>
        <SpendingByPerson people={people} monthTransactions={transactionsThisMonth} allTransactions={transactions} accounts={accounts} />
        {pinRow("household_spending", "Spending by person, this month")}
      </div>

      <div className="household-cards">
        <PeopleCard members={familyMembers} onAdd={onManageMembers} onRename={onRenameMember} onRemove={onRemoveMember} />
        <section className="card" data-month-by-person>
          <h2 className="reports-section-title">{monthLabel} by person</h2>
          <MonthByPersonTable totals={totals} monthLabel={monthLabel} />
        </section>
        <section className="card">
          <h2 className="reports-section-title">Net worth by person</h2>
          <p className="modal-message-secondary">Today's values, whatever month is chosen.</p>
          <ul className="breakdown-list">{totals.map(person => <li key={person.id ?? "shared"}>
            <span>{person.name}</span><span>{formatAmount(person.netWorth)}</span>
          </li>)}</ul>
        </section>
      </div>

      {budgetReadReady && <div className="card" data-budget-by-person>
        <h2 className="reports-section-title">Budget by person, {monthLabel}</h2>
        <p className="modal-message-secondary">
          Budgets are shared per category — there's no separate target per person, just each person's share of what's
          already been spent.
        </p>
        {categories.length === 0 ? (
          <p className="empty-state">No budgeted spending yet this month.</p>
        ) : (
          <BudgetByPersonTable people={people} categories={categories} />
        )}
        {pinRow("household_budget", "Budget by person")}
      </div>}
    </div>
  );
}
