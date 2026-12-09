import { monthEndDate, monthHeading, monthKeys, PRESET_LABELS, presetRange } from "../../../shared/lib/reportRange";
import { inProgressNote, summaryFigures } from "../../reports/summaryFigures";
import type { CardModule } from "./types";

/** Income, spending and savings rate: the Reports page's summary strip, over the saved Reports range. */
export const incomeSummary: CardModule = {
  id: "income_summary",
  render: (ctx) => {
    const today = new Date();
    const { from, to } = presetRange(ctx.reportsPreset, today);
    const months = monthKeys(from, to);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Income, spending and savings rate</span>
        <span className="field-hint">{PRESET_LABELS[ctx.reportsPreset]}: {monthHeading(months[0], true)} – {monthHeading(months[months.length - 1], true)}</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    const snapshot = ctx.reportSnapshot;
    if (!snapshot) {
      return message(ctx.reportSnapshotFailed ? "Couldn't load this. Open the full report to try again." : "Loading…");
    }
    const { income, spending, net, savingsRate } = summaryFigures(snapshot.flow);
    if (income === 0 && spending === 0) return message("No income or spending in this period yet.");

    const note = inProgressNote(monthEndDate(to), today);
    return (
      <>
        {head}
        <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))" }}>
          {note && <p className="field-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>{note}</p>}
          <div className="stat tint-blue">
            <span className="stat-value">{ctx.formatAmount(income.toFixed(2))}</span>
            <span className="stat-label">Income</span>
          </div>
          <div className="stat tint-red">
            <span className="stat-value">{ctx.formatAmount(spending.toFixed(2))}</span>
            <span className="stat-label">Spending</span>
          </div>
          <div className="stat tint-accent">
            <span className={net < 0 ? "stat-value report-over-budget" : "stat-value"}>{ctx.formatAmount(net.toFixed(2))}</span>
            <span className="stat-label">Income minus spending</span>
          </div>
          <div className="stat tint-teal">
            <span className="stat-value">{savingsRate === null ? "—" : `${savingsRate.toFixed(0)}%`}</span>
            <span className="stat-label">Savings rate</span>
            {savingsRate === null && <span className="stat-sub">No income in this period</span>}
          </div>
        </div>
      </>
    );
  },
  target: (ctx) => ({ page: "reports", tab: "income", preset: ctx.reportsPreset }),
};
