import { STATS_GRID_STYLE } from "./statsGrid";
import type { FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import { STATISTIC } from "../../comparisons/ComparisonCard";
import { ageGroupLabel, cardNotice, differenceText, formatWhole, metricTitle, referencePeriodLabel, unitSuffix } from "../../comparisons/format";
import type { MetricId } from "../../comparisons/types";
import type { CardModule } from "./types";

/** The page's notices for these two statuses send the person to controls only the page has, so on a card they say where to go. */
const CARD_NOTICE_BODY: Partial<Record<string, string>> = {
  cohort_choice_required: "The age range you entered covers more than one age group in the official figures. Open the full report to pick the one to use.",
  incomplete: "Some of what makes up your figure is unassigned or not yet confirmed, so there is no peer comparison yet. Open the full report to review it.",
};

/** One comparison, drawn from the same CardView the Reports page's comparison card is: your figure, the peer figure
 * and the difference come from the existing formatters, never recomputed. One card for each metric. */
function comparisonCard(id: FixedWidgetId, which: MetricId): CardModule {
  return {
    id,
    render: (ctx) => {
      const head = (hint?: string) => (
        <div className="card-head">
          <span className="reports-section-title">Compare your {metricTitle(which).toLowerCase()}</span>
          {hint && <span className="field-hint">{hint}</span>}
        </div>
      );
      const message = (text: string) => <>{head()}<p className="empty-state">{text}</p></>;

      if (ctx.comparisonsFailed) return message("Couldn't load this. Open the full report to try again.");
      if (ctx.comparisonsConfigured == null) return message("Loading…");
      if (ctx.comparisonsConfigured === false) {
        return message("Compare your finances with people your age. Open the full report to set this up.");
      }
      if (!ctx.comparisons) return message("Loading…");

      const view = ctx.comparisons.cards.find((c) => c.result.metric === which);
      if (!view) return message("Nothing can be compared yet.");
      if (!view.visible) return message("This comparison is hidden until you add the details it needs. Open the full report to add them.");

      const { result, metric } = view;
      const pageNotice = cardNotice(result);
      const notice = pageNotice && { ...pageNotice, body: CARD_NOTICE_BODY[result.status] ?? pageNotice.body };
      const adjusted = result.reference;
      // As on the page: a benchmark gap still shows the person's own total, but only a confirmed one.
      const trusted = result.status !== "unavailable" || metric.completeness === "confirmed";
      const shown = trusted ? (result.localValue ?? metric.value) : null;
      const comparing = adjusted !== null && result.dollarDifference !== null;

      return (
        <>
          {head(adjusted ? `Ages ${ageGroupLabel(adjusted.reference.ageMin, adjusted.reference.ageMax)} · ${referencePeriodLabel(adjusted.reference.period)}` : undefined)}
          {shown !== null && (
            <div className="stats card-stats" style={STATS_GRID_STYLE}>
              <div className="stat tint-blue">
                <span className="stat-value" data-cmp-you>{formatWhole(shown)}</span>
                <span className="stat-label">{metric.unit === "usd_balance" ? "Your" : "Your amount"} <span data-cmp-unit>{unitSuffix(metric.unit)}</span></span>
              </div>
              {comparing && (
                <div className="stat tint-accent">
                  <span className="stat-value" data-cmp-peer>{formatWhole(adjusted.adjustedValue)}</span>
                  <span className="stat-label">Peers</span>
                </div>
              )}
            </div>
          )}
          {notice && (
            <div className={`cmp-notice cmp-notice-${notice.tone}`} data-cmp-notice>
              <strong>{notice.title}</strong>
              <span>{notice.body}</span>
            </div>
          )}
          {comparing && (
            <>
              <p className="cmp-difference" data-cmp-difference>{differenceText(result.dollarDifference ?? "0", result.percentDifference)}</p>
              <p className="field-hint" data-cmp-reference>
                {STATISTIC[adjusted.reference.statistic]} for {adjusted.reference.population}, ages {ageGroupLabel(adjusted.reference.ageMin, adjusted.reference.ageMax)}.
                {" "}
                {referencePeriodLabel(adjusted.reference.period)} figures in {adjusted.adjustedBasisMonth} dollars.
              </p>
              {adjusted.reference.universe === "holders" && <p className="field-hint">Only people who hold this are in the official figure.</p>}
            </>
          )}
        </>
      );
    },
    target: () => ({ page: "reports", tab: "comparisons" }),
  };
}

export const comparisonCards: CardModule[] = [
  comparisonCard("comparison_income", "income"),
  comparisonCard("comparison_spending", "spending"),
  comparisonCard("comparison_savings", "savings"),
  comparisonCard("comparison_investments", "investments"),
  comparisonCard("comparison_debt", "debt"),
];
