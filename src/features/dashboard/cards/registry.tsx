import type { FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import { categoriesByMonth } from "./categories_by_month";
import { dailySpending } from "./daily_spending";
import { incomeFlow } from "./income_flow";
import { incomeSummary } from "./income_summary";
import type { CardModule } from "./types";

/** Reports cards drawn by DashboardView through `renderWidget`'s lookup; each card's task adds its entry. */
export const CARD_REGISTRY: Partial<Record<FixedWidgetId, CardModule>> = {
  income_summary: incomeSummary,
  income_flow: incomeFlow,
  categories_by_month: categoriesByMonth,
  daily_spending: dailySpending,
};
