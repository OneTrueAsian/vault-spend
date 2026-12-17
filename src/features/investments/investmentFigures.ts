/** Figures the Investments page and its Dashboard cards both show (VS-120), so the two cannot disagree. */
import { formatDisplayDate, formatDisplayDateTime } from "../../shared/lib/format";
import { sumMoney } from "../../shared/lib/money";
import { projectGoal } from "../../shared/lib/projections";
import type { ReportSelections } from "../../shared/lib/reportSelections";
import type { Holding, PortfolioPoint } from "../../shared/lib/types";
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
