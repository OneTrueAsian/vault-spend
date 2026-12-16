import type { CashFlow, CategoryAmount, YoyCashFlow } from "../../shared/lib/types";
import { CATEGORY_COLORS } from "../../shared/ui/categoryPalette";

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
