import { DonutChart, fmtMoneyShort } from "../../../shared/ui/charts";
import { sumMoney } from "../../../shared/lib/money";
import { donutData } from "../../investments/investmentFigures";
import type { CardModule } from "./types";

/** The Investments page's Allocation ring: what the holdings are in, by kind. */
export const allocationCard: CardModule = {
  id: "allocation",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Allocation</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    if (data.holdings.length === 0) return message("No holdings yet.");
    const slices = donutData(data.holdings);
    const total = sumMoney(data.holdings.map((h) => h.value));

    return (
      <>
        {head}
        <div className="donut-with-legend">
          <DonutChart data={slices} size={132} />
          <div>
            {slices.map((d) => (
              <div className="chart-legend-item" key={d.label} style={{ marginBottom: 8 }}>
                <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                {d.label}
                <span className="account-col" style={{ marginLeft: "auto" }}>
                  {fmtMoneyShort(d.value)} ({total ? ((d.value / total) * 100).toFixed(0) : 0}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      </>
    );
  },
  target: () => ({ page: "investments", tab: "mix" }),
};
