import { BarChart } from "../../../shared/ui/charts";
import { incomeVsExpenses } from "../../reports/cashFlowFigures";
import type { CardModule } from "./types";

/** The Cash Flow page's Income vs. expenses, over its saved range. No click-through: the month's detail belongs to the page. */
export const incomeVsExpensesCard: CardModule = {
  id: "income_vs_expenses",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Income vs. expenses</span>
        {data && <span className="field-hint">Last {data.range} months</span>}
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.cashFlow) return message("Couldn't load this. Open the full report to try again.");
    const cashFlow = data?.cashFlow;
    if (!cashFlow) return message("Loading…");
    const { net, savingsRate, barData, hasActivity } = incomeVsExpenses(cashFlow);
    if (!hasActivity) return message("No income or spending in this period.");

    return (
      <>
        {head}
        <BarChart data={barData} height={240} caption="Income and expenses by month" />
        <div className="chart-legend">
          <div className="chart-legend-item">
            <span className="chart-legend-swatch" style={{ background: "var(--positive)" }}></span>
            Income · {ctx.formatAmount(cashFlow.total_income)}
          </div>
          <div className="chart-legend-item">
            <span className="chart-legend-swatch" style={{ background: "var(--negative)" }}></span>
            Expenses · {ctx.formatAmount(cashFlow.total_expense)}
          </div>
          <div className="chart-legend-item" style={{ marginLeft: "auto", fontWeight: 700 }}>
            Net {ctx.formatAmount(net.toFixed(2))} ({savingsRate.toFixed(0)}% savings rate)
          </div>
        </div>
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "by-month" }),
};
