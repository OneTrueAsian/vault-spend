import { formatDisplayDate } from "../../../shared/lib/format";
import { LineChart } from "../../../shared/ui/charts";
import { forecastChartPoints, forecastHorizons } from "../../reports/forecastChart";
import { forecastHint } from "../../reports/forecastNotes";
import { lowestPoint } from "../../reports/lowestPoint";
import type { CardModule } from "./types";

/** The Cash Flow page's Forecast, over its saved length. No Coming up list: the card links to it. */
export const cashForecast: CardModule = {
  id: "cash_forecast",
  render: (ctx) => {
    const data = ctx.cashFlowCards;
    // The page shows the length only as its pressed button, so the card names it.
    const horizon = data && (forecastHorizons(new Date()).find((h) => h.days === data.forecastDays)?.label ?? `${data.forecastDays} days`);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Cash forecast</span>
        {horizon && <span className="field-hint">Next {horizon}</span>}
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (data?.failed.forecast) return message("Couldn't load this. Open the full report to try again.");
    const forecast = data?.forecast;
    if (!forecast) return message("Loading…");
    const low = forecast.uses_recurring ? lowestPoint(forecast.points) : null;

    return (
      <>
        {head}
        <LineChart points={forecastChartPoints(forecast.points)} height={200} caption="Projected balance by day" />
        {low && (
          <p className="forecast-lowest">
            Lowest balance: <strong>{ctx.formatAmount(low.balance.toFixed(2))}</strong> on {formatDisplayDate(low.date)}
          </p>
        )}
        <p className="chart-hint">{forecastHint(forecast)}</p>
      </>
    );
  },
  target: () => ({ page: "cashflow", tab: "forecast" }),
};
