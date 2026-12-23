import { STATS_GRID_STYLE } from "./statsGrid";
import { monthEndDate, monthKeys, periodLabel, presetRange, yearlySummary } from "../../../shared/lib/reportRange";
import type { MonthTotal } from "../../../shared/lib/types";
import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { inProgressNote } from "../../reports/summaryFigures";
import { yearCaption } from "../../reports/yearCaption";
import type { CardModule } from "./types";

/** Year by year over the saved Reports range, from the report's month totals via the page's own `yearlySummary`.
 * Summary is the latest year's income, spending and savings rate; Full detail is the page's whole table. With a short
 * range (Last 6 months) that is one part-year, so Summary and Full detail show the same row. */
export const yearByYear: CardModule = {
  id: "year_by_year",
  render: (ctx, detail) => {
    const today = new Date();
    const { from, to } = presetRange(ctx.reportsPreset, today);
    const months = monthKeys(from, to);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Year by year</span>
        <span className="field-hint">{periodLabel(ctx.reportsPreset, months)}</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const snapshot = ctx.reportSnapshot;
    if (!snapshot) {
      return message(ctx.reportSnapshotFailed ? "Couldn't load this. Open the full report to try again." : "Loading…");
    }
    const years = yearlySummary(snapshot.flow.months as MonthTotal[]);
    // A range with no income or spending in any month is empty, even though the page would list a row of zeros.
    if (years.every((y) => y.income === 0 && y.expense === 0)) return message("Nothing in this range.");

    const money = (n: number) => ctx.formatAmount(n.toFixed(2));
    const rate = (r: number | null) => (r === null ? "No income" : `${r.toFixed(0)}%`);
    const inProgress = inProgressNote(monthEndDate(to), today) !== null;

    if (detail === "full") {
      return (
        <>
          {head}
          <ScrollRegion className="table-scroll report-card-scroll" label="Year by year, in full">
            <table className="ledger">
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="amount-col">Income</th>
                  <th className="amount-col">Spending</th>
                  <th className="amount-col">Income minus spending</th>
                  <th className="amount-col">Savings rate</th>
                </tr>
              </thead>
              <tbody>
                {years.map((y) => {
                  const caption = yearCaption(y.year, from, to, inProgress);
                  return (
                    <tr key={y.year} data-report-year={y.year}>
                      <td>
                        {y.year}
                        {caption && <div className="field-hint">{caption}</div>}
                      </td>
                      <td className="amount-col">{money(y.income)}</td>
                      <td className="amount-col">{money(y.expense)}</td>
                      <td className={y.net < 0 ? "amount-col report-over-budget" : "amount-col"}>{money(y.net)}</td>
                      <td className="amount-col">{rate(y.savingsRate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      );
    }

    const latest = years[years.length - 1];
    const caption = yearCaption(latest.year, from, to, inProgress);
    return (
      <>
        {head}
        <p className="field-hint" data-year-label>{caption ? `${latest.year} (${caption})` : latest.year}</p>
        <div className="stats card-stats" style={STATS_GRID_STYLE}>
          <div className="stat tint-blue">
            <span className="stat-value" data-year-income>{money(latest.income)}</span>
            <span className="stat-label">Income</span>
          </div>
          <div className="stat tint-red">
            <span className="stat-value" data-year-spending>{money(latest.expense)}</span>
            <span className="stat-label">Spending</span>
          </div>
          <div className="stat tint-accent">
            <span className="stat-value" data-year-rate>{rate(latest.savingsRate)}</span>
            <span className="stat-label">Savings rate</span>
          </div>
        </div>
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "years", preset: ctx.reportsPreset }),
};
