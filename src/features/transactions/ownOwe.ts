import { groupOf, netWorthContribution } from "../../shared/lib/accountGroups";
import { sumMoney } from "../../shared/lib/money";
import type { Account, Asset } from "../../shared/lib/types";
import type { Segment } from "../../shared/ui/SegmentBar";

/** "What you own and owe" (VS-31), for the Accounts page and its Dashboard card. Hidden accounts count. An
 * overpaid card makes the owed figure negative: it keeps its real figure, and the bar gives it no width. */
export function ownAndOwe(accounts: Account[], propertyTotal: number) {
  const contributionOf = (groups: string[]) =>
    accounts.filter((a) => groups.includes(groupOf(a.account_type))).reduce((s, a) => s + netWorthContribution(a), 0);
  const liabilities = contributionOf(["credit", "loan"]);
  const assetsTotal =
    accounts.filter((a) => !["credit", "loan"].includes(groupOf(a.account_type))).reduce((s, a) => s + netWorthContribution(a), 0) + propertyTotal;
  const ownKinds: Segment[] = [
    { label: "Investments and other", amount: contributionOf(["investment", "other"]), color: "var(--cat-1)" },
    { label: "Cash and savings", amount: contributionOf(["cash"]), color: "var(--cat-2)" },
    { label: "Property and valuables", amount: propertyTotal, color: "var(--cat-3)" },
  ].filter((k) => k.amount !== 0);
  const oweKind: Segment = { label: "Cards and loans", amount: -liabilities, color: "var(--cat-5)" };
  return { assetsTotal, liabilities, netWorth: assetsTotal + liabilities, ownKinds, oweKind };
}

/** Property and valuables: the total, and the things by value, then name. */
export function propertyFigures(assets: Asset[]) {
  return {
    total: sumMoney(assets.map((a) => a.value)),
    sorted: [...assets].sort((a, b) => parseFloat(b.value) - parseFloat(a.value) || a.name.localeCompare(b.name)),
  };
}
