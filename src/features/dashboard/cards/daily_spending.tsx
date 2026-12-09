import { STATS_GRID_STYLE } from "./statsGrid";
import { useEffect, useRef } from "react";
import { formatDisplayDate, toLocalIsoDate } from "../../../shared/lib/format";
import { monthKeys, periodLabel, presetRange } from "../../../shared/lib/reportRange";
import { buildHeatmapWeeks, heatmapBucket, heatmapScaleMax, type DailyAmount } from "../../../shared/ui/heatmap";
import { ChartValues } from "../../../shared/ui/ChartValues";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { dailySpendSummary, heatmapRange } from "../../reports/dailySpend";
import type { CardModule } from "./types";

const BUCKET_COLORS = ["var(--surface-2)", "color-mix(in srgb, var(--accent) 25%, var(--surface))", "color-mix(in srgb, var(--accent) 50%, var(--surface))", "color-mix(in srgb, var(--accent) 75%, var(--surface))", "var(--accent)"];

/** The calendar grid, scrolled to its newest weeks. Cells carry the date as their label and the amount in their
 * title, as real text from the context's formatter, so Hide amounts masks it. */
function DailyGrid({ daily, from, to, formatAmount }: { daily: DailyAmount[]; from: string; to: string; formatAmount: (amount: string) => string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const weeks = buildHeatmapWeeks(daily, from, to);
  const days = weeks.flat().filter((d) => d.inRange);
  const max = heatmapScaleMax(days.map((d) => d.amount));
  useEffect(() => {
    const frame = frameRef.current;
    if (frame) frame.scrollLeft = frame.scrollWidth;
  }, [from, to, weeks.length]);
  return (
    <>
      <ScrollRegion className="table-scroll" label="Daily spending, in full" innerRef={(el) => { frameRef.current = el; }}>
        <div className="heatmap-grid" data-daily-grid>
          {weeks.map((week, wi) => (
            <div key={wi} className="heatmap-week-col">
              {week.map((day) => day.inRange ? (
                <div
                  key={day.date}
                  className="heatmap-cell"
                  role="img"
                  data-heatmap-day={day.date}
                  style={{ background: BUCKET_COLORS[heatmapBucket(day.amount, max)], cursor: "default" }}
                  aria-label={formatDisplayDate(day.date)}
                  title={`${formatDisplayDate(day.date)}: ${formatAmount(day.amount.toFixed(2))}`}
                />
              ) : (
                <div key={day.date} className="heatmap-cell" aria-hidden="true" style={{ visibility: "hidden" }} />
              ))}
            </div>
          ))}
        </div>
      </ScrollRegion>
      <ChartValues label="daily spending">
        <table>
          <caption>Daily spending totals</caption>
          <thead><tr><th>Date</th><th>Spent</th></tr></thead>
          <tbody>
            {days.filter((d) => d.amount > 0).map((d) => (
              <tr key={d.date}><td>{formatDisplayDate(d.date)}</td><td>{formatAmount(d.amount.toFixed(2))}</td></tr>
            ))}
          </tbody>
        </table>
      </ChartValues>
    </>
  );
}

/** Daily spending: the Reports page's heatmap figures over the saved Reports range, from the snapshot's daily totals. */
export const dailySpending: CardModule = {
  id: "daily_spending",
  render: (ctx, detail) => {
    const today = new Date();
    const { from, to } = presetRange(ctx.reportsPreset, today);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Daily spending</span>
        <span className="field-hint">{periodLabel(ctx.reportsPreset, monthKeys(from, to))}</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const snapshot = ctx.reportSnapshot;
    if (!snapshot) {
      return message(ctx.reportSnapshotFailed ? "Couldn't load this. Open the full report to try again." : "Loading…");
    }
    const range = heatmapRange(from, to, toLocalIsoDate(today));
    const daily = snapshot.daily.map((d) => ({ date: d.date, amount: parseFloat(d.amount) }));
    const { total, days, busiest } = dailySpendSummary(daily, range.from, range.to);
    if (!busiest) return message("No spending in this range.");

    const money = (n: number) => ctx.formatAmount(n.toFixed(2));
    return (
      <>
        {head}
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <div className="stat tint-red">
            <span className="stat-value" data-daily-total>{money(total)}</span>
            <span className="stat-label">Spent</span>
          </div>
          <div className="stat tint-blue">
            <span className="stat-value" data-daily-busiest-amount>{money(busiest.amount)}</span>
            <span className="stat-label">Busiest day: <span data-daily-busiest-date>{formatDisplayDate(busiest.date)}</span></span>
          </div>
          <div className="stat tint-accent">
            <span className="stat-value" data-daily-days>{days}</span>
            <span className="stat-label">Days with spending</span>
          </div>
        </div>
        {detail === "full" && <DailyGrid daily={daily} from={range.from} to={range.to} formatAmount={ctx.formatAmount} />}
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "daily", preset: ctx.reportsPreset }),
};
