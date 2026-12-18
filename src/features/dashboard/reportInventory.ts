import type { FixedWidgetId } from "../../shared/lib/dashboardLayout";

type Entry = { cards: FixedWidgetId[] } | { card: FixedWidgetId } | { pending: "VS-118" | "VS-119" | "VS-120" | "VS-121" };

/** Every tab of Reports, Cash Flow and Investments: the Dashboard card (or cards, `cards`) that opens it, or the
 * story that will add one (VS-117). A new tab fails the test until it is listed here. One entry covers a whole tab, so a
 * tab with a card can still hold reports that have none (People, Money put in), and reports above the tabs are not
 * listed. */
export const REPORT_INVENTORY: Record<string, Entry> = {
  "reports:income": { cards: ["income_summary", "income_flow"] },
  "reports:categories": { cards: ["categories_by_month"] },
  "reports:daily": { cards: ["daily_spending"] },
  "reports:people": { cards: ["net_worth_by_member", "spending_by_member", "spending_by_tag"] },
  "reports:savings": { cards: ["savings_rate_trend"] },
  "reports:years": { cards: ["year_by_year"] },
  "reports:comparisons": {
    cards: ["comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt"],
  },
  "cashflow:forecast": { cards: ["cash_forecast"] },
  "cashflow:by-month": { cards: ["income_vs_expenses"] },
  "cashflow:one-month": { cards: ["top_categories", "top_merchants"] },
  "cashflow:last-year": { cards: ["cashflow_last_year"] },
  "cashflow:debt": { cards: ["debt_payoff"] },
  "investments:holdings": { cards: ["portfolio_summary", "portfolio_history", "holdings"] },
  "investments:mix": { cards: ["allocation", "target_allocation"] },
  "investments:growth": { cards: ["goal_projection"] },
  "investments:money-in": { cards: ["money_put_in"] },
};
