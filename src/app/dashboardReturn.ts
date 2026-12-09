// VS-118: the pure helpers behind a Dashboard card's "Open full report" link and the way back, kept out
// of App so they can be tested without rendering it.
import type { WidgetId } from "../shared/lib/dashboardLayout";
import type { RangePreset } from "../shared/lib/reportRange";
import type { Tab } from "../shared/native/appTypes";
import type { ReportTarget } from "../features/dashboard/cards/types";
import type { CashFlowTab } from "../features/reports/CashFlowView";
import type { ReportsTab } from "../features/reports/ReportsOverview";
import type { InvestmentsTab } from "../features/investments/InvestmentsView";

/** The tab a Dashboard link asks a page to open on (VS-31). */
export type PageStartTab = { cashflow?: CashFlowTab; reports?: ReportsTab; investments?: InvestmentsTab };

/** The page a card's report was opened on, while its "Back to Dashboard" bar is showing. */
export type DashboardReturn = { page: ReportTarget["page"] } | null;

/** The range to open Reports on: the card's own, and only while the Dashboard return is set. Deriving it from the
 * return means no navigation away can leave a stale range behind. */
export function reportsInitialPreset(dashboardReturn: DashboardReturn, preset: RangePreset | undefined): RangePreset | undefined {
  return dashboardReturn?.page === "reports" ? preset : undefined;
}

/** The start tabs with the target's tab set for its page; other pages' keys are left as they were. */
export function startTabsFor(target: ReportTarget, current: PageStartTab): PageStartTab {
  if (!target.tab) return current;
  if (target.page === "reports") return { ...current, reports: target.tab as ReportsTab };
  if (target.page === "cashflow") return { ...current, cashflow: target.tab as CashFlowTab };
  if (target.page === "investments") return { ...current, investments: target.tab as InvestmentsTab };
  return current;
}

/** The sidebar page a target opens. Transactions is the ledger and Goals is the buckets page. */
export function tabForPage(page: ReportTarget["page"]): Tab {
  if (page === "transactions") return "ledger";
  if (page === "goals") return "buckets";
  return page;
}

/** True when the layout holds a card drawn from the Reports snapshot. */
export function snapshotNeeded(widgets: readonly WidgetId[]): boolean {
  return widgets.some((id) => id === "income_summary" || id === "income_flow" || id === "categories_by_month" || id === "daily_spending" || id === "year_by_year");
}

/** True when the layout holds a comparison card. */
export function comparisonsNeeded(widgets: readonly WidgetId[]): boolean {
  return widgets.some((id) => id.startsWith("comparison_"));
}
