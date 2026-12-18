import { savedTopMerchantsMonth } from "../../../shared/lib/reportSelections";
import type { CardModule } from "./types";

/** The Cash Flow page's Top merchants, for the month picked there. */
export const topMerchantsCard: CardModule = {
  id: "top_merchants",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    const otherMonth = data && savedTopMerchantsMonth(data.month.year, data.month.month, new Date());
    const monthName = otherMonth ? new Date(otherMonth.year, otherMonth.month - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : null;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Top merchants</span>
        {monthName && <span className="account-col">{monthName}</span>}
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.month) return message("Couldn't load this. Open the full report to try again.");
    if (!data?.monthData) return message("Loading…");
    const merchants = data.monthData.top_merchants.slice(0, 8);
    if (merchants.length === 0) return message(monthName ? `No spending in ${monthName}.` : "No spending yet this month.");
    // Largest first, as the backend sends them: each bar is relative to the first.
    const largest = parseFloat(merchants[0].amount);

    return (
      <>
        {head}
        {merchants.map((m) => (
          <div key={m.description} style={{ marginBottom: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: 5 }}>
              <span style={{ fontWeight: 600 }}>{m.description}</span>
              <span className="amount-col">{ctx.formatAmount(m.amount)}</span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${(parseFloat(m.amount) / largest) * 100}%` }} />
            </div>
          </div>
        ))}
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "one-month" }),
};
