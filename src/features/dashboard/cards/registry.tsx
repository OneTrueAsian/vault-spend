import type { FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import { categoriesByMonth } from "./categories_by_month";
import { dailySpending } from "./daily_spending";
import { incomeFlow } from "./income_flow";
import { incomeSummary } from "./income_summary";
import { netWorthByMemberCard } from "./net_worth_by_member";
import { spendingByMemberCard } from "./spending_by_member";
import { spendingByTagCard } from "./spending_by_tag";
import type { CardModule } from "./types";

/** Reports cards drawn by DashboardView through `renderWidget`'s lookup; each card's task adds its entry. */
export const CARD_REGISTRY: Partial<Record<FixedWidgetId, CardModule>> = {
  income_summary: incomeSummary,
  income_flow: incomeFlow,
  categories_by_month: categoriesByMonth,
  daily_spending: dailySpending,
  spending_by_member: spendingByMemberCard,
  spending_by_tag: spendingByTagCard,
  net_worth_by_member: netWorthByMemberCard,
};
