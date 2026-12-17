/** Figures the Investments page and its Dashboard cards both show (VS-120), so the two cannot disagree. */
import { monthIndex, summarizeAccumulation, type AccountSummary, type MonthFlow } from "../../shared/lib/accumulation";
import { formatDisplayDate, formatDisplayDateTime } from "../../shared/lib/format";
import { sumMoney } from "../../shared/lib/money";
import { projectGoal } from "../../shared/lib/projections";
import type { ReportSelections } from "../../shared/lib/reportSelections";
import type { Account, Holding, InvestmentAccumulation, PortfolioPoint } from "../../shared/lib/types";
import { categoryColor } from "../../shared/ui/categoryPalette";
import { driftStatus, targetsTotal, type AllocationRow } from "./allocation";

/** What the holdings are in, per kind, in the order each kind first appears: the ring and bar colours follow it. */
export function donutData(holdings: { asset_class: string | null; value: string }[]) {
  const byClass = new Map<string, number>();
  for (const h of holdings) {
    const key = h.asset_class ?? "Other";
    byClass.set(key, (byClass.get(key) ?? 0) + parseFloat(h.value));
  }
  return Array.from(byClass.entries()).map(([label, value], i) => ({ label, value, color: categoryColor(i) }));
}

/** How far a kind is from its target; a dash when it has none. */
export function driftText({ driftPoints }: Pick<AllocationRow, "driftPoints">): string {
  if (driftPoints === null) return "—";
  const status = driftStatus(driftPoints);
  const side = status === "over" ? " over" : status === "under" ? " under" : "";
  return `${driftPoints > 0 ? "+" : ""}${driftPoints.toFixed(1)} pts${side}`;
}

/** The sentence under the target table. */
export function targetsSummary(targets: { percent: string }[]): string {
  const total = targetsTotal(targets);
  if (total === 0) return "No targets set.";
  return `Targets add up to ${Number(total.toFixed(1))}%${Math.abs(total - 100) < 0.05 ? "." : " — they should total 100%."}`;
}

/** The portfolio's value, cost and gain, and today's change over the holdings that have a price from today. */
export function portfolioTotals(holdings: Pick<Holding, "value" | "cost_basis" | "day_gain_loss" | "prev_close" | "shares">[]) {
  const totalValue = sumMoney(holdings.map((h) => h.value));
  const totalCost = sumMoney(holdings.map((h) => h.cost_basis));
  const holdingsWithDayData = holdings.filter((h) => h.day_gain_loss !== null);
  const totalDayGain = sumMoney(holdingsWithDayData.map((h) => h.day_gain_loss as string));
  const totalDayPrevValue = holdingsWithDayData.reduce(
    (s, h) => s + parseFloat(h.shares) * parseFloat(h.prev_close as string),
    0,
  );
  return {
    totalValue,
    totalCost,
    totalGain: totalValue - totalCost,
    holdingsWithDayCount: holdingsWithDayData.length,
    totalDayGain,
    totalDayGainPct: totalDayPrevValue !== 0 ? (totalDayGain / totalDayPrevValue) * 100 : null,
  };
}

/** The goal projection from the saved what-if figures. The starting balance follows the portfolio's value until one is typed. */
export function goalFigures(figures: ReportSelections["goalProjection"], portfolioTotal: number) {
  const startingBalance = figures.startingBalance ?? portfolioTotal.toFixed(2);
  const start = parseFloat(startingBalance) || 0;
  const monthly = parseFloat(figures.monthlyContribution) || 0;
  const returnPct = parseFloat(figures.annualReturnPct) || 0;
  const { years } = figures;
  const points = projectGoal(start, monthly, returnPct, years);
  const final = points[points.length - 1].balance;
  const contributed = start + monthly * 12 * years;
  return { startingBalance, start, monthly, returnPct, years, points, final, contributed, growth: final - contributed };
}

/** The largest holdings by value; equal values keep the order they came in. */
export function topHoldings<T extends { value: string }>(holdings: T[], count: number): T[] {
  return [...holdings].sort((a, b) => parseFloat(b.value) - parseFloat(a.value)).slice(0, count);
}

/** How fresh the prices are. `livePrices` is null until the setting has been read. */
export function priceFreshness(
  holdings: Pick<Holding, "day_gain_loss">[],
  livePrices: { enabled: boolean; lastTried: string | null } | null,
): string[] {
  const counted = `${holdings.filter((h) => h.day_gain_loss !== null).length} of ${holdings.length} priced today`;
  if (!livePrices) return [counted];
  if (!livePrices.enabled) return [counted, "Prices are entered by hand."];
  const { lastTried } = livePrices;
  return [counted, lastTried ? `Live prices last tried ${formatDisplayDateTime(lastTried)}` : "Live prices haven't been tried yet."];
}

/** What stands in for the value chart until there are two points to join. */
export function historyPendingText(history: PortfolioPoint[], formatAmount: (amount: string) => string): string {
  const first = history.length === 1 ? ` (first point: ${formatAmount(history[0].value)} on ${formatDisplayDate(history[0].date)}).` : ".";
  return `Vault Spend records your portfolio's value each day you open it or refresh prices, so this chart fills in as time passes${first}`;
}

export const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The calendar month `offset` months after the month `today` falls in, as "Jun 2031". */
export function labelForOffset(today: string, offset: number): string {
  const index = monthIndex(today.slice(0, 7)) + offset;
  return `${MONTH_NAMES[index % 12]} ${Math.floor(index / 12)}`;
}

export function toMonthFlows(a: InvestmentAccumulation): MonthFlow[] {
  return a.months.map((m) => ({ month: m.month, moneyIn: parseFloat(m.money_in), moneyOut: parseFloat(m.money_out) }));
}

export function summaryFor(account: Account, a: InvestmentAccumulation, inflationPct: number, todaysDollars: boolean, today: string): AccountSummary {
  return summarizeAccumulation({
    worthNow: parseFloat(account.current_balance),
    months: toMonthFlows(a),
    totalIn: parseFloat(a.total_in),
    totalOut: parseFloat(a.total_out),
    plan: {
      monthlyContribution: a.plan.monthly_contribution === null ? null : parseFloat(a.plan.monthly_contribution),
      annualReturnPct: parseFloat(a.plan.annual_return_pct),
      withdrawMonth: a.plan.withdraw_month,
      withdrawYears: a.plan.withdraw_years,
    },
    today,
    inflationPct,
    todaysDollars,
  });
}

/** One row per investment account, the totals, and the words that go with the projected total. */
export function accumulationRows(accounts: Account[], accumulations: InvestmentAccumulation[], inflationPct: string, todaysDollars: boolean, today: string) {
  const byId = new Map(accumulations.map((a) => [a.account_id, a]));
  const inflation = parseFloat(inflationPct) || 0;
  const rows = accounts.filter((a) => a.account_type === "investment").flatMap((account) => {
    const acc = byId.get(account.id);
    if (!acc) return [];
    const summary = summaryFor(account, acc, inflation, todaysDollars, today);
    const projectedDate = summary.projectedFinal === null ? null : labelForOffset(today, summary.monthsToWithdraw ?? 0);
    return [{ account, summary, projectedDate }];
  });
  const sum = (pick: (s: AccountSummary) => number) => rows.reduce((total, r) => total + pick(r.summary), 0);
  const projectedCount = rows.filter((r) => r.summary.status === "ok").length;
  const withoutDate = rows.length - projectedCount;
  const leftOut = withoutDate > 0 ? `; ${withoutDate} account${withoutDate === 1 ? " has" : "s have"} no usable withdraw date and ${withoutDate === 1 ? "isn't" : "aren't"} in it` : "";
  const dollars = todaysDollars ? ` — all in today's dollars at ${inflationPct}%/yr` : "";
  return {
    rows,
    invested: sum((s) => s.netInvested),
    worth: sum((s) => s.worthNow),
    growth: sum((s) => s.growth),
    monthly: sum((s) => s.monthly),
    projected: projectedCount > 0 ? sum((s) => s.projectedFinal ?? 0) : null,
    // Each row carries its own date; the total says it is a sum of those, not one date's value.
    caption: `each at its own date${withoutDate > 0 ? ` · ${withoutDate} left out` : ""}`,
    note:
      projectedCount > 0
        ? `The projected total adds each account's number at its own withdraw date${leftOut}${dollars}.`
        : "Set a withdraw date on an account's Details page to see a projection.",
  };
}
