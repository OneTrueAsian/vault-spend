import type { ReportSnapshot } from "../../shared/native/financialContracts";
import type { CashFlow, CategoryAmount, YoyCashFlow } from "../../shared/lib/types";
import { CATEGORY_COLORS } from "../../shared/ui/categoryPalette";
import type { StackedRow } from "../../shared/ui/StackedRows";

/** What the bar charts need: one group per month, and whether any bar has a value. */
const hasActivity = (data: { values: { value: number }[] }[]) => data.some((month) => month.values.some((value) => value.value !== 0));

/** Income vs. expenses over the loaded months, for the Cash Flow page and its Dashboard card. */
export function incomeVsExpenses(cashFlow: CashFlow) {
  const totalIncome = parseFloat(cashFlow.total_income);
  const totalExpense = parseFloat(cashFlow.total_expense);
  const net = totalIncome - totalExpense;
  const savingsRate = totalIncome ? (net / totalIncome) * 100 : 0;
  const barData = cashFlow.months.map((m) => ({
    label: m.month_label,
    values: [
      { value: parseFloat(m.income), color: "var(--positive)", name: "Income" },
      { value: parseFloat(m.expense), color: "var(--negative)", name: "Expenses" },
    ],
  }));
  return { net, savingsRate, barData, hasActivity: hasActivity(barData) };
}

/** Each month's net this year beside the same month last year; index-aligned with `yoy.current`. */
export function yearOverYearGroups(yoy: YoyCashFlow | null) {
  const barData = (yoy?.current ?? []).map((m, i) => {
    const prior = yoy?.prior_year[i];
    return {
      label: m.month_label,
      values: [
        { value: parseFloat(m.income) - parseFloat(m.expense), color: "var(--positive)", name: "This year" },
        {
          value: prior ? parseFloat(prior.income) - parseFloat(prior.expense) : 0,
          color: "var(--accent)",
          name: "Last year",
        },
      ],
    };
  });
  return { barData, hasActivity: hasActivity(barData) };
}

/** One month's top categories as ring slices, each with its change on the month before. `previousSpending` must be
 * uncapped: a category can be in this month's top list without having been in last month's. */
export function topCategorySlices(current: CategoryAmount[], previousSpending: CategoryAmount[]) {
  const previousByCategory = new Map(previousSpending.map((c) => [c.category, parseFloat(c.amount)]));
  const slices = current.map((c, i) => {
    const value = parseFloat(c.amount);
    return { label: c.category, value, color: CATEGORY_COLORS[i % CATEGORY_COLORS.length], trend: trendOf(value, previousByCategory.get(c.category) ?? 0) };
  });
  // The total matches what the ring itself sums to: the shown slices only.
  return { slices, total: slices.reduce((sum, d) => sum + d.value, 0) };
}

/** The change badge; null when there was no spending in either month. */
function trendOf(current: number, previous: number): { text: string; className: string } | null {
  if (previous <= 0) return current > 0 ? { text: "New", className: "category-trend category-trend-new" } : null;
  const pct = ((current - previous) / previous) * 100;
  const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "–";
  const direction = pct > 0 ? " category-trend-up" : pct < 0 ? " category-trend-down" : "";
  return { text: `${arrow} ${Math.abs(pct).toFixed(0)}%`, className: `category-trend${direction}` };
}

export const monthName = (year: number, month: number, style: "short" | "long") =>
  new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: style });
const monthKey = (m: { year: number; month: number }) => `${m.year}-${String(m.month).padStart(2, "0")}`;

/** The six calendar months ending with this one. */
export function lastSixMonths(today: Date) {
  const to = { year: today.getFullYear(), month: today.getMonth() + 1 };
  const first = new Date(to.year, to.month - 6, 1);
  const from = { year: first.getFullYear(), month: first.getMonth() + 1 };
  return { from, to, key: `${monthKey(from)}..${monthKey(to)}` };
}

/** A row for every month in the report, even one with no spending: its segments are that month's
 * category cells, and its tick is what came in (the same income figure Month by month draws). Every
 * row stacks its categories in one order, largest over the six months first, as the legend lists them. */
export function sixMonthRows(snapshot: ReportSnapshot): StackedRow[] {
  const totals = new Map<string, number>();
  for (const c of snapshot.cells) totals.set(c.category, (totals.get(c.category) ?? 0) + parseFloat(c.amount));
  const rank = (category: string) => totals.get(category) ?? 0;
  return snapshot.flow.months.map((m) => {
    const income = parseFloat(m.income);
    return {
      label: monthName(m.year, m.month, "short"),
      segments: snapshot.cells
        .filter((c) => c.month === monthKey(m))
        .map((c) => ({ category: c.category, amount: parseFloat(c.amount) }))
        .sort((a, b) => rank(b.category) - rank(a.category)),
      tick: income > 0 ? income : undefined,
    };
  });
}
