import type { CashFlow, YoyCashFlow } from "../../shared/lib/types";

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
