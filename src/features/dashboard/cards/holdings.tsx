import { priceFreshness, topHoldings } from "../../investments/investmentFigures";
import type { CardModule } from "./types";

/** The five largest holdings by value. A list, not a table, so a long account name wraps and no amount is covered.
 * No share quantities: Hide amounts cannot mask them. */
export const holdingsCard: CardModule = {
  id: "holdings",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Holdings</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    if (data.holdings.length === 0) return message("No holdings yet.");

    return (
      <>
        {head}
        <ul className="holding-rows">
          {topHoldings(data.holdings, 5).map((h) => {
            const gain = parseFloat(h.gain_loss);
            return (
              <li key={h.id}>
                <div className="holding-name">
                  <div className="account-name-cell" data-part="symbol">{h.symbol}</div>
                  <span className="account-col" data-part="account">{h.account_name}</span>
                </div>
                <div className="holding-figures">
                  <div data-part="value">{ctx.formatAmount(h.value)}</div>
                  <div className={gain < 0 ? "account-col report-over-budget" : "account-col"} data-part="gain">
                    Gain/loss {gain > 0 ? "+" : ""}
                    {ctx.formatAmount(h.gain_loss)}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {priceFreshness(data.holdings, data.livePrices).map((line) => <p className="modal-message-secondary" key={line}>{line}</p>)}
      </>
    );
  },
  target: () => ({ page: "investments", tab: "holdings" }),
};
