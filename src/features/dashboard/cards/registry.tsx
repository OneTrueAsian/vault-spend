import type { FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import type { CardModule } from "./types";

/** Reports cards drawn by DashboardView through `renderWidget`'s lookup; each card's task adds its entry. */
export const CARD_REGISTRY: Partial<Record<FixedWidgetId, CardModule>> = {};
