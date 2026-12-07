import type { FixedWidgetId } from "../../shared/lib/dashboardLayout";

type Entry = { card: FixedWidgetId } | { pending: "VS-118" | "VS-119" | "VS-120" | "VS-121" };

/** Every tab of Reports, Cash Flow and Investments: the Dashboard card that opens it, or the story that will add one
 * (VS-117). A new tab fails the test until it is listed here. One entry covers a whole tab, so a tab with a card can
 * still hold reports that have none (People, Look at one month, Mix and targets), and reports above the tabs are not
 * listed. */
export const REPORT_INVENTORY: Record<string, Entry> = {
  "reports:income": { pending: "VS-118" },
  "reports:categories": { pending: "VS-118" },
  "reports:daily": { pending: "VS-118" },
  "reports:people": { card: "net_worth_by_member" },
  "reports:savings": { pending: "VS-118" },
  "reports:years": { pending: "VS-118" },
  "reports:comparisons": { pending: "VS-118" },
  "cashflow:forecast": { pending: "VS-119" },
  "cashflow:by-month": { pending: "VS-119" },
  "cashflow:one-month": { card: "top_merchants" },
  "cashflow:last-year": { pending: "VS-119" },
  "cashflow:debt": { card: "debt_payoff" },
  "investments:holdings": { pending: "VS-120" },
  "investments:mix": { card: "allocation" },
  "investments:growth": { pending: "VS-120" },
  "investments:money-in": { pending: "VS-120" },
};
