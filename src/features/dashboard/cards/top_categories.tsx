import { savedTopMerchantsMonth } from "../../../shared/lib/reportSelections";
import { DonutChart, fmtMoneyShort } from "../../../shared/ui/charts";
import { topCategorySlices } from "../../reports/cashFlowFigures";
import type { CardModule } from "./types";

/** The Cash Flow page's Top categories, for the month picked there. No click-through: the page's one puts amounts in
 * attributes, where Hide amounts can't reach them. */
export const topCategoriesCard: CardModule = {
  id: "top_categories",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    const month = data && new Date(data.month.year, data.month.month - 1, 1);
    const otherMonth = data && savedTopMerchantsMonth(data.month.year, data.month.month, new Date());
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Top categories</span>
        {otherMonth && <span className="account-col">{month!.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>}
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.month) return message("Couldn't load this. Open the full report to try again.");
    if (!data?.monthData) return message("Loading…");
    const { slices, total } = topCategorySlices(data.monthData.top_categories, data.previousMonthSpending);
    if (slices.length === 0) return message("No spending yet.");

    return (
      <>
        {head}
        <div className="donut-with-legend">
          <DonutChart data={slices} size={132} center={{ value: fmtMoneyShort(total), label: month!.toLocaleDateString("en-US", { month: "long" }) }} />
          <div>
            {slices.map((d) => (
              <div className="chart-legend-item" key={d.label} style={{ marginBottom: 8 }}>
                <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                {d.label}
                <span className="account-col" style={{ marginLeft: "auto" }}>{fmtMoneyShort(d.value)}</span>
                {d.trend && <span className={d.trend.className} title="Vs. the prior month">{d.trend.text}</span>}
              </div>
            ))}
          </div>
        </div>
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "one-month" }),
};
