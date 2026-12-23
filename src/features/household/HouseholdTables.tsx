// The Household page's three blocks that its Dashboard cards also draw (VS-121).
import type { Account, Transaction } from "../../shared/lib/types";
import { formatAmount } from "../../shared/lib/format";
import { CategoryIcon } from "../../shared/ui/icons";
import { StackedRows } from "../../shared/ui/StackedRows";
import { biggestOneOffNotes, spendingByPersonRows } from "./spendingByPerson";
import type { budgetByPerson, personTotals, Person } from "./householdFigures";

export function SpendingByPerson({ people, monthTransactions, allTransactions, accounts }: {
  people: Person[];
  monthTransactions: Transaction[];
  allTransactions: Transaction[];
  accounts: Account[];
}) {
  const oneOffNotes = biggestOneOffNotes(people, monthTransactions, allTransactions);
  return (
    <>
      <StackedRows rows={spendingByPersonRows(people, monthTransactions, accounts)} caption="Spending by person and category" tickLabel="What they earned" emptyText="No spending this month." valuesToggle />
      {oneOffNotes.length > 0 && (
        <ul className="household-spending-notes">
          {oneOffNotes.map((note) => (
            <li key={note.name} data-spending-note>
              {note.name}'s biggest one-off cost: {note.description}, {formatAmount(note.amount.toFixed(2))}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function MonthByPersonTable({ totals, monthLabel }: { totals: ReturnType<typeof personTotals>; monthLabel: string }) {
  return (
    <div className="household-table-scroll" role="region" aria-label={`${monthLabel} by person`} tabIndex={0}>
      <table className="ledger">
        <thead><tr><th>Person</th><th className="amount-col">Income</th><th className="amount-col">Spending</th></tr></thead>
        <tbody>{totals.map(person => <tr key={person.id ?? "shared"}>
          <td>{person.name}</td><td className="amount-col">{formatAmount(person.income)}</td><td className="amount-col">{formatAmount(person.spending)}</td>
        </tr>)}</tbody>
      </table>
    </div>
  );
}

export function BudgetByPersonTable({ people, categories }: { people: Person[]; categories: ReturnType<typeof budgetByPerson> }) {
  return (
    <div className="household-table-scroll" role="region" aria-label="Budget by person" tabIndex={0}>
      <table className="ledger">
        <thead><tr>
          <th>Category</th><th className="amount-col">Planned</th>
          {people.map(person => <th key={person.id ?? "shared"} className="amount-col">{person.name}</th>)}
        </tr></thead>
        <tbody>{categories.map(({ category, budgeted, rows }) => {
          const amounts = people.map(person => rows.filter(row => row.member_id === person.id).reduce((n, row) => n + Number(row.actual), 0));
          const scale = amounts.reduce((n, amount) => n + Math.max(0, amount), 0);
          return <tr key={category}>
            <td><span className="cell-with-icon"><span className="row-icon-badge"><CategoryIcon category={category} /></span>{category}</span></td><td className="amount-col">{formatAmount(budgeted)}</td>
            {people.map((person, i) => <td key={person.id ?? "shared"} className="amount-col">
              <span className="household-person-value">
                <span className="household-person-bar" aria-hidden="true"><span style={{width: `${scale > 0 ? Math.max(0, amounts[i]) / scale * 100 : 0}%`}} /></span>
                <span>{formatAmount(amounts[i])}</span>
              </span>
            </td>)}
          </tr>;
        })}</tbody>
      </table>
    </div>
  );
}
