import type { FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import { allocationCard } from "./allocation";
import { billAuditCard } from "./bill_audit";
import { billCalendarCard } from "./bill_calendar";
import { budgetPlanCard } from "./budget_plan";
import { cashForecast } from "./cash_forecast";
import { cashflowLastYear } from "./cashflow_last_year";
import { categoriesByMonth } from "./categories_by_month";
import { comparisonCards } from "./comparison";
import { dailySpending } from "./daily_spending";
import { debtPayoffCard } from "./debt_payoff";
import { goalProjectionCard } from "./goal_projection";
import { holdingsCard } from "./holdings";
import { householdBudgetCard } from "./household_budget";
import { householdSpendingCard } from "./household_spending";
import { incomeFlow } from "./income_flow";
import { incomeSummary } from "./income_summary";
import { incomeVsExpensesCard } from "./income_vs_expenses";
import { moneyPutInCard } from "./money_put_in";
import { netWorthByMemberCard } from "./net_worth_by_member";
import { ownAndOweCard } from "./own_and_owe";
import { portfolioHistoryCard } from "./portfolio_history";
import { portfolioSummaryCard } from "./portfolio_summary";
import { propertyValuablesCard } from "./property_valuables";
import { recurringTotalsCard } from "./recurring_totals";
import { savingsRateTrend } from "./savings_rate_trend";
import { sixMonths } from "./six_months";
import { spendingByMemberCard } from "./spending_by_member";
import { spendingByTagCard } from "./spending_by_tag";
import { targetAllocationCard } from "./target_allocation";
import { topCategoriesCard } from "./top_categories";
import { topMerchantsCard } from "./top_merchants";
import { yearByYear } from "./year_by_year";
import type { CardModule } from "./types";

/** Reports, Cash Flow, Investments and planning cards drawn by DashboardView through `renderWidget`'s lookup; each card's task adds its entry. */
export const CARD_REGISTRY: Partial<Record<FixedWidgetId, CardModule>> = {
  income_summary: incomeSummary,
  income_flow: incomeFlow,
  categories_by_month: categoriesByMonth,
  daily_spending: dailySpending,
  spending_by_member: spendingByMemberCard,
  spending_by_tag: spendingByTagCard,
  net_worth_by_member: netWorthByMemberCard,
  savings_rate_trend: savingsRateTrend,
  year_by_year: yearByYear,
  six_months: sixMonths,
  cash_forecast: cashForecast,
  income_vs_expenses: incomeVsExpensesCard,
  cashflow_last_year: cashflowLastYear,
  top_categories: topCategoriesCard,
  top_merchants: topMerchantsCard,
  debt_payoff: debtPayoffCard,
  allocation: allocationCard,
  target_allocation: targetAllocationCard,
  portfolio_summary: portfolioSummaryCard,
  portfolio_history: portfolioHistoryCard,
  holdings: holdingsCard,
  goal_projection: goalProjectionCard,
  money_put_in: moneyPutInCard,
  budget_plan: budgetPlanCard,
  recurring_totals: recurringTotalsCard,
  bill_calendar: billCalendarCard,
  bill_audit: billAuditCard,
  own_and_owe: ownAndOweCard,
  property_valuables: propertyValuablesCard,
  household_spending: householdSpendingCard,
  household_budget: householdBudgetCard,
  ...Object.fromEntries(comparisonCards.map((card) => [card.id, card])),
};
