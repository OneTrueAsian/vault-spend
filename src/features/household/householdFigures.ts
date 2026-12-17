// The Household page's figures, shared with its two Dashboard cards (VS-121).
import { isIncomeTransaction, netWorthContribution } from "../../shared/lib/accountGroups";
import { isTransferTransaction } from "../../shared/lib/transfers";
import type { Account, Asset, FamilyMember, MemberBudgetActual, Transaction } from "../../shared/lib/types";

export type Person = { id: number | null; name: string };

export const transactionsOfMonth = (transactions: Transaction[], year: number, month: number) =>
  transactions.filter((t) => t.date.startsWith(`${year}-${String(month).padStart(2, "0")}`));

/** The family, then anyone else the figures name (historical figures stay visible when a snapshot holds a member outside
 * the current roster), then Shared. */
export function householdPeople(
  familyMembers: FamilyMember[], monthTransactions: Transaction[], accounts: Account[], assets: Asset[], memberActuals: MemberBudgetActual[] = [],
): Person[] {
  const people: Person[] = [...familyMembers];
  for (const row of [...monthTransactions, ...accounts, ...assets, ...memberActuals]) {
    if (row.member_id !== null && row.member_name && !people.some((p) => p.id === row.member_id)) {
      people.push({ id: row.member_id, name: row.member_name });
    }
  }
  people.push({ id: null, name: "Shared" });
  return people;
}

export function personTotals(people: Person[], monthTransactions: Transaction[], accounts: Account[], assets: Asset[]) {
  return people.map((person) => ({
    ...person,
    income: monthTransactions.filter((t) => t.member_id === person.id && isIncomeTransaction(t, accounts)).reduce((n, t) => n + Number(t.amount), 0),
    spending: monthTransactions.filter((t) => t.member_id === person.id && Number(t.amount) < 0 && !isTransferTransaction(t)).reduce((n, t) => n - Number(t.amount), 0),
    netWorth: accounts.filter((a) => a.member_id === person.id).reduce((n, a) => n + netWorthContribution(a), 0)
      + assets.filter((a) => a.member_id === person.id).reduce((n, a) => n + Number(a.value), 0),
  }));
}

/** This month's per-member actuals by category, in the order the categories first appear (already sorted by the backend).
 * Spending categories only; income is not budgeted per person. */
export function budgetByPerson(memberActuals: MemberBudgetActual[]): { category: string; budgeted: string; rows: MemberBudgetActual[] }[] {
  const byCategory = new Map<string, MemberBudgetActual[]>();
  for (const row of memberActuals) {
    if (row.budget_group === "income") continue;
    if (!byCategory.has(row.category)) byCategory.set(row.category, []);
    byCategory.get(row.category)!.push(row);
  }
  return [...byCategory].map(([category, rows]) => ({ category, budgeted: rows[0].budgeted, rows }));
}
