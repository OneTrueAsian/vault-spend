import { getCurrentGeneration, getProfileUiState, saveOwner, setProfileUiState } from "./profileUiState";

/** The always-available Dashboard widgets, plus the 4 report sections
 * that can also be pinned onto the Dashboard from their home tab (Cash
 * Flow, Investments, Reports). "Pinning" and picking a widget from the
 * "+ Add widget" modal are the same operation — both just add the id to
 * the current layout — so there's no separate "unlocked" concept to track. */
export type CoreWidgetId =
  | "stat_net_worth"
  | "stat_cash"
  | "stat_debt"
  | "stat_investments"
  | "runway"
  | "safe_to_spend"
  | "needs_a_look"
  | "insights"
  | "net_worth_trend"
  | "spending_this_month"
  | "month_budget"
  | "upcoming_bills"
  | "recent_transactions"
  | "goals_overview";

export type PinnedReportWidgetId = "top_merchants" | "debt_payoff" | "allocation" | "net_worth_by_member";

/** Reports page sections that can also sit on the Dashboard as cards (VS-118). */
export type ReportCardWidgetId =
  | "income_summary"
  | "income_flow"
  | "categories_by_month"
  | "daily_spending"
  | "spending_by_member"
  | "spending_by_tag"
  | "savings_rate_trend"
  | "year_by_year"
  | "comparison_income"
  | "comparison_spending"
  | "comparison_savings"
  | "comparison_investments"
  | "comparison_debt";

/** Cash Flow sections that can also sit on the Dashboard as cards (VS-119). */
export type CashFlowCardWidgetId = "six_months" | "cash_forecast" | "income_vs_expenses" | "cashflow_last_year" | "top_categories";

/** Investments sections that can also sit on the Dashboard as cards (VS-120), besides `allocation`. */
export type InvestmentCardWidgetId = "portfolio_summary" | "portfolio_history" | "holdings" | "target_allocation" | "goal_projection" | "money_put_in";

/** Budget, Recurring, Accounts and Household reports that can also sit on the Dashboard as cards (VS-121). */
export type PlanningCardWidgetId =
  | "budget_plan"
  | "recurring_totals"
  | "bill_calendar"
  | "bill_audit"
  | "own_and_owe"
  | "property_valuables"
  | "household_spending"
  | "household_budget";

/** The fixed, always-the-same-shape widgets — the ones `WIDGET_CATALOG`
 * and `LAYOUT_PRESETS` enumerate. */
export type FixedWidgetId = CoreWidgetId | PinnedReportWidgetId | ReportCardWidgetId | CashFlowCardWidgetId | InvestmentCardWidgetId | PlanningCardWidgetId;

/** A widget scoped to one specific account/bucket/investment account,
 * chosen by the user from the "+ Add widget" dialog rather than picked
 * from the fixed catalog. Holdings have no `account_id` (InvestmentsView
 * already groups them by `account_name`), so investment widgets key by
 * name — the same string that page already treats as the account's
 * identity. */
export type AccountWidgetId = `account:${number}`;
export type BucketWidgetId = `bucket:${number}`;
export type InvestmentWidgetId = `investment:${string}`;
/** A watch tile (VS-46): spending on one category, tag, store or saved filter, keyed by its name. */
export type WatchKind = "category" | "tag" | "store" | "filter";
export type WatchWidgetId = `watch:${WatchKind}:${string}`;

export type WidgetId = FixedWidgetId | AccountWidgetId | BucketWidgetId | InvestmentWidgetId | WatchWidgetId;

export function accountWidgetId(accountId: number): AccountWidgetId {
  return `account:${accountId}`;
}
export function bucketWidgetId(bucketId: number): BucketWidgetId {
  return `bucket:${bucketId}`;
}
export function investmentWidgetId(accountName: string): InvestmentWidgetId {
  return `investment:${accountName}`;
}

export function watchWidgetId(kind: WatchKind, name: string): WatchWidgetId {
  return `watch:${kind}:${name}`;
}

const WATCH_ID = /^watch:(category|tag|store|filter):(.+)$/s;

export function parseWidgetId(
  id: WidgetId,
):
  | { kind: "fixed"; id: FixedWidgetId }
  | { kind: "account"; targetId: number }
  | { kind: "bucket"; targetId: number }
  | { kind: "investment"; accountName: string }
  | { kind: "watch"; watchKind: WatchKind; name: string } {
  const watch = WATCH_ID.exec(id);
  if (watch) return { kind: "watch", watchKind: watch[1] as WatchKind, name: watch[2] };
  if (id.startsWith("account:")) return { kind: "account", targetId: Number(id.slice("account:".length)) };
  if (id.startsWith("bucket:")) return { kind: "bucket", targetId: Number(id.slice("bucket:".length)) };
  if (id.startsWith("investment:")) return { kind: "investment", accountName: id.slice("investment:".length) };
  return { kind: "fixed", id: id as FixedWidgetId };
}

/** The 4 stat-card widgets — kept as one contiguous list so DashboardView
 * can lay out however many of them are still on the layout, and adjacent to
 * each other, as one shared row instead of 4 full-width stacked cards. */
export const STAT_WIDGET_IDS: readonly WidgetId[] = ["stat_net_worth", "stat_cash", "stat_debt", "stat_investments"];

/** The page a card's report lives on, by its sidebar name; "Dashboard" for cards no other page has. */
export type WidgetSource = "Dashboard" | "Cash Flow" | "Investments" | "Reports" | "Budget" | "Recurring" | "Goals" | "Transactions" | "Household" | "Accounts";

export const WIDGET_CATALOG: { id: FixedWidgetId; label: string; group: "core" | "report"; source: WidgetSource }[] = [
  { id: "stat_net_worth", label: "Net Worth", group: "core", source: "Dashboard" },
  { id: "stat_cash", label: "Cash", group: "core", source: "Dashboard" },
  { id: "stat_debt", label: "Debt", group: "core", source: "Dashboard" },
  { id: "stat_investments", label: "Investments", group: "core", source: "Dashboard" },
  { id: "runway", label: "Runway", group: "core", source: "Dashboard" },
  { id: "safe_to_spend", label: "Safe to spend", group: "core", source: "Dashboard" },
  { id: "needs_a_look", label: "To do", group: "core", source: "Dashboard" },
  { id: "insights", label: "Insights", group: "core", source: "Dashboard" },
  { id: "net_worth_trend", label: "Net worth trend", group: "core", source: "Dashboard" },
  { id: "spending_this_month", label: "Spending so far", group: "core", source: "Dashboard" },
  { id: "month_budget", label: "This month's budget", group: "core", source: "Budget" },
  { id: "budget_plan", label: "Spending against the plan", group: "report", source: "Budget" },
  { id: "upcoming_bills", label: "Upcoming bills", group: "core", source: "Recurring" },
  { id: "recurring_totals", label: "Bills and income totals", group: "report", source: "Recurring" },
  { id: "bill_calendar", label: "Bill calendar", group: "report", source: "Recurring" },
  { id: "bill_audit", label: "Bill costs", group: "report", source: "Recurring" },
  { id: "recent_transactions", label: "Recent transactions", group: "core", source: "Transactions" },
  { id: "goals_overview", label: "Savings goals", group: "core", source: "Goals" },
  { id: "six_months", label: "Six months at a glance", group: "report", source: "Cash Flow" },
  { id: "cash_forecast", label: "Cash forecast", group: "report", source: "Cash Flow" },
  { id: "income_vs_expenses", label: "Income vs. expenses", group: "report", source: "Cash Flow" },
  { id: "cashflow_last_year", label: "This year vs. last year", group: "report", source: "Cash Flow" },
  { id: "top_categories", label: "Top categories", group: "report", source: "Cash Flow" },
  { id: "top_merchants", label: "Top merchants", group: "report", source: "Cash Flow" },
  { id: "debt_payoff", label: "Debt payoff planner", group: "report", source: "Cash Flow" },
  { id: "portfolio_summary", label: "Portfolio summary", group: "report", source: "Investments" },
  { id: "portfolio_history", label: "Portfolio value over time", group: "report", source: "Investments" },
  { id: "holdings", label: "Holdings", group: "report", source: "Investments" },
  { id: "allocation", label: "Allocation", group: "report", source: "Investments" },
  { id: "target_allocation", label: "Target allocation", group: "report", source: "Investments" },
  { id: "goal_projection", label: "Goal projection", group: "report", source: "Investments" },
  { id: "money_put_in", label: "Accumulation & projection", group: "report", source: "Investments" },
  { id: "net_worth_by_member", label: "Net worth by person", group: "report", source: "Reports" },
  { id: "income_summary", label: "Income, spending and savings rate", group: "report", source: "Reports" },
  { id: "income_flow", label: "Where income went", group: "report", source: "Reports" },
  { id: "categories_by_month", label: "Categories by month", group: "report", source: "Reports" },
  { id: "daily_spending", label: "Daily spending", group: "report", source: "Reports" },
  { id: "spending_by_member", label: "Spending by person, over a period", group: "report", source: "Reports" },
  { id: "spending_by_tag", label: "Spending by tag", group: "report", source: "Reports" },
  { id: "savings_rate_trend", label: "Savings rate", group: "report", source: "Reports" },
  { id: "year_by_year", label: "Year by year", group: "report", source: "Reports" },
  { id: "comparison_income", label: "Compare your income", group: "report", source: "Reports" },
  { id: "comparison_spending", label: "Compare your spending", group: "report", source: "Reports" },
  { id: "comparison_savings", label: "Compare your savings", group: "report", source: "Reports" },
  { id: "comparison_investments", label: "Compare your investments", group: "report", source: "Reports" },
  { id: "comparison_debt", label: "Compare your debt", group: "report", source: "Reports" },
  { id: "own_and_owe", label: "What you own and owe", group: "report", source: "Accounts" },
  { id: "property_valuables", label: "Property and valuables", group: "report", source: "Accounts" },
  { id: "household_spending", label: "Spending by person, this month", group: "report", source: "Household" },
  { id: "household_budget", label: "Budget by person", group: "report", source: "Household" },
];

const CATALOG_IDS = new Set(WIDGET_CATALOG.map((w) => w.id));

/** A plain-words name for a widget, for spoken messages. Pinned account, goal, investment and watch cards share one name. */
export function widgetLabel(id: WidgetId): string {
  return WIDGET_CATALOG.find((w) => w.id === id)?.label ?? "Pinned card";
}

/** A saved id is either one of the fixed catalog entries, or a
 * well-formed reference to a specific account/bucket/investment account.
 * Whether that *target* still exists is checked at render time
 * (DashboardView has the live data; this module doesn't) — a dead
 * reference is pruned from the saved layout once App.tsx notices the
 * target is gone. */
function isValidWidgetId(id: unknown): id is WidgetId {
  if (typeof id !== "string") return false;
  if (CATALOG_IDS.has(id as FixedWidgetId)) return true;
  if (/^(account|bucket):\d+$/.test(id)) return true;
  if (/^investment:.+$/.test(id)) return true;
  // VS-46. A build from before watch tiles drops these ids when it loads the layout, like any id it doesn't know.
  if (WATCH_ID.test(id)) return true;
  return false;
}

/** Cards that no longer exist as one: each became two (VS-114). Only saved lists still name them. */
export type LegacyWidgetId = "trend_spending" | "budget_bills";
type SavedWidgetId = WidgetId | LegacyWidgetId;

const SPLIT_CARDS: Record<LegacyWidgetId, WidgetId[]> = {
  trend_spending: ["net_worth_trend", "spending_this_month"],
  budget_bills: ["month_budget", "upcoming_bills"],
};

function isLegacyId(id: unknown): id is LegacyWidgetId {
  return id === "trend_spending" || id === "budget_bills";
}

/** A saved list in today's cards: combined cards are replaced where they stand, unknown ids and repeats are dropped.
 * Insights used to be part of the To do card, so a list written before version 2 (no marker, or it still names a
 * combined card) gets it right after To do. */
export function upgradeLayoutIds(ids: readonly unknown[], beforeV2: boolean): WidgetId[] {
  const widgets = [...new Set(ids.flatMap((id) => (isLegacyId(id) ? SPLIT_CARDS[id] : [id])).filter(isValidWidgetId))];
  const todo = widgets.indexOf("needs_a_look");
  if ((beforeV2 || ids.some(isLegacyId)) && todo !== -1 && !widgets.includes("insights")) widgets.splice(todo + 1, 0, "insights");
  return widgets;
}

/** A layout with one category watch moved to the category's new name (VS-46): renaming keeps the tile. */
export function renameCategoryWatch(widgets: WidgetId[], oldName: string, newName: string): WidgetId[] {
  const from = watchWidgetId("category", oldName), to = watchWidgetId("category", newName);
  if (!widgets.includes(from)) return widgets;
  return widgets.includes(to) ? widgets.filter((w) => w !== from) : widgets.map((w) => (w === from ? to : w));
}

/** Safe to spend first (it sits beside Ask the Vault in the top row when it is on, as it is by default;
 * turned off, the Dashboard starts with the stat tiles), then money, what needs doing, Runway and the
 * reports (1.3.0 UI review, s6; Safe to spend first: VS-149, owner decision following the demo).
 * Savings goals comes last, after Recent transactions, as in v9 (VS-31 F6). */
export const DEFAULT_LAYOUT: WidgetId[] = [
  "safe_to_spend",
  "stat_net_worth",
  "stat_cash",
  "stat_debt",
  "stat_investments",
  "needs_a_look",
  "insights",
  "runway",
  "net_worth_trend",
  "spending_this_month",
  "month_budget",
  "upcoming_bills",
  "recent_transactions",
  "goals_overview",
];

/** The default before Safe to spend moved to the top (Safe to spend after To do). A saved layout that
 * is exactly this list belongs to someone who never rearranged their Dashboard, so
 * `loadDashboard` gives them the new default instead. */
export const OLD_DEFAULT_LAYOUT_V3: readonly SavedWidgetId[] = [
  "stat_net_worth",
  "stat_cash",
  "stat_debt",
  "stat_investments",
  "needs_a_look",
  "safe_to_spend",
  "runway",
  "trend_spending",
  "budget_bills",
  "recent_transactions",
  "goals_overview",
];

/** The 1.3.0 default, before the Savings goals card. A saved layout that is exactly this list
 * belongs to someone who never rearranged their Dashboard, so `loadDashboard` gives them the
 * new default instead. */
export const OLD_DEFAULT_LAYOUT_V2: readonly SavedWidgetId[] = [
  "stat_net_worth",
  "stat_cash",
  "stat_debt",
  "stat_investments",
  "needs_a_look",
  "safe_to_spend",
  "runway",
  "trend_spending",
  "budget_bills",
  "recent_transactions",
];

/** The default order before 1.3.0. A saved layout that is exactly this list belongs to someone who
 * never rearranged their Dashboard, so `loadDashboard` gives them the new default instead. */
export const OLD_DEFAULT_LAYOUT_V1: readonly SavedWidgetId[] = [
  "stat_net_worth",
  "stat_cash",
  "stat_debt",
  "stat_investments",
  "runway",
  "safe_to_spend",
  "needs_a_look",
  "trend_spending",
  "budget_bills",
  "recent_transactions",
];

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export const LAYOUT_PRESETS = {
  default: DEFAULT_LAYOUT,
  bills_focus: [
    "stat_net_worth",
    "stat_cash",
    "stat_debt",
    "stat_investments",
    "safe_to_spend",
    "needs_a_look",
    "insights",
    "month_budget",
    "upcoming_bills",
    "debt_payoff",
    "recent_transactions",
  ],
  investor_focus: [
    "stat_net_worth",
    "stat_cash",
    "stat_debt",
    "stat_investments",
    "net_worth_trend",
    "spending_this_month",
    "allocation",
    "net_worth_by_member",
    "runway",
  ],
} satisfies Record<string, WidgetId[]>;

export type LayoutPresetKey = keyof typeof LAYOUT_PRESETS;

/** Widths a built-in preset gives its cards. Investor Focus had Net worth trend and Spending side by side in one card. */
export const LAYOUT_PRESET_WIDTHS: Partial<Record<LayoutPresetKey, CardWidths>> = {
  investor_focus: { net_worth_trend: 6 },
};

export const LAYOUT_PRESET_LABELS: Record<LayoutPresetKey, string> = {
  default: "Default",
  bills_focus: "Bills Focus",
  investor_focus: "Investor Focus",
};

export type CardWidth = 3 | 4 | 6 | 8 | 12;
/** Cards with a width of their own, in twelfths of the Dashboard. A card at its default width is not listed. */
export type CardWidths = Partial<Record<WidgetId, CardWidth>>;

const SMALL_WIDTHS: readonly CardWidth[] = [3, 4, 6];
const REPORT_WIDTHS: readonly CardWidth[] = [4, 6, 8, 12];
const WIDE_REPORT_WIDTHS: readonly CardWidth[] = [6, 8, 12];

/** Report cards that are wide by default (charts and tables with many columns). */
const WIDE_REPORT_CARDS: readonly WidgetId[] = ["income_flow", "categories_by_month", "daily_spending", "year_by_year", "six_months", "cash_forecast", "holdings", "money_put_in", "bill_calendar", "household_budget"];

export function cardWidthRules(id: WidgetId): { allowed: readonly CardWidth[]; initial: CardWidth } {
  if (STAT_WIDGET_IDS.includes(id)) return { allowed: SMALL_WIDTHS, initial: 3 };
  if (parseWidgetId(id).kind !== "fixed") return { allowed: SMALL_WIDTHS, initial: 4 };
  if (WIDE_REPORT_CARDS.includes(id)) return { allowed: WIDE_REPORT_WIDTHS, initial: 8 };
  if (id === "savings_rate_trend") return { allowed: REPORT_WIDTHS, initial: 6 };
  if (id === "income_summary" || id === "spending_by_member" || id === "spending_by_tag" || id.startsWith("comparison_")) {
    return { allowed: REPORT_WIDTHS, initial: 4 };
  }
  if (id === "safe_to_spend") return { allowed: REPORT_WIDTHS, initial: 12 };
  if (id === "runway") return { allowed: [4, 6, 12], initial: 4 };
  if (id === "net_worth_trend") return { allowed: [6, 8, 12], initial: 8 };
  if (id === "debt_payoff") return { allowed: [6, 8, 12], initial: 6 };
  return { allowed: REPORT_WIDTHS, initial: 6 };
}

/** The width a card is shown at. A saved value the card does not allow reads as its default. */
export function cardWidth(id: WidgetId, widths: CardWidths): CardWidth {
  const { allowed, initial } = cardWidthRules(id);
  const saved = widths[id];
  return saved !== undefined && allowed.includes(saved) ? saved : initial;
}

/** `widths` cut down to the allowed, non-default widths of the cards in `widgets`. A removed card's width goes with it. */
export function cardWidthsFor(widgets: readonly WidgetId[], widths: CardWidths): CardWidths {
  const kept: CardWidths = {};
  for (const id of widgets) {
    const width = cardWidth(id, widths);
    if (width !== cardWidthRules(id).initial) kept[id] = width;
  }
  return kept;
}

/** How much a card shows: its short form, or everything the Reports page shows for it. */
export type CardDetail = "summary" | "full";
/** Cards set to show everything. A card at "summary" is not listed. */
export type CardDetails = Partial<Record<WidgetId, CardDetail>>;

/** Cards that have a summary and a full form. */
export const CARDS_WITH_DETAIL: ReadonlySet<FixedWidgetId> = new Set<FixedWidgetId>([
  "income_flow",
  "categories_by_month",
  "daily_spending",
  "spending_by_tag",
  "year_by_year",
  "debt_payoff",
  "money_put_in",
  "budget_plan",
  "bill_audit",
  "property_valuables",
  "upcoming_bills",
  "goals_overview",
  "recent_transactions",
]);

/** The detail a card is shown at. A card without a detail setting always reads as its summary. */
export function cardDetail(id: WidgetId, details: CardDetails): CardDetail {
  return details[id] === "full" && CARDS_WITH_DETAIL.has(id as FixedWidgetId) ? "full" : "summary";
}

/** `details` cut down to the "full" cards of `widgets` that have a detail setting. A removed card's detail goes with it. */
export function cardDetailsFor(widgets: readonly WidgetId[], details: CardDetails): CardDetails {
  const kept: CardDetails = {};
  for (const id of widgets) if (cardDetail(id, details) === "full") kept[id] = "full";
  return kept;
}

/** `renameCategoryWatch` for the widths: the card keeps its size under the new name. `widgets` is the layout before the rename. */
export function renameCategoryWatchWidths(widgets: WidgetId[], widths: CardWidths, oldName: string, newName: string): CardWidths {
  const from = watchWidgetId("category", oldName), to = watchWidgetId("category", newName);
  const { [from]: width, ...rest } = widths;
  if (width === undefined) return widths;
  return widgets.includes(to) ? rest : { ...rest, [to]: width };
}

/** Net worth trend and Spending were one card, side by side. At its usual two thirds the trend leaves no room for a
 * half card, so a list that still names the combined card shows it at half width, unless exactly two thirds of its row
 * are free. `widgets` is the list after the split; Safe to spend, when first, sits in the top row and not in the grid. */
function splitCardWidths(saved: readonly unknown[], widgets: WidgetId[]): CardWidths {
  const trend = widgets.indexOf("net_worth_trend");
  if (!saved.includes("trend_spending") || trend === -1) return {};
  let used = 0;
  for (const id of widgets.slice(widgets[0] === "safe_to_spend" ? 1 : 0, trend)) {
    const width = cardWidthRules(id).initial;
    used = used + width > 12 ? width : used + width;
  }
  return used === 4 ? {} : { net_worth_trend: 6 };
}

/** Cards only a build with the version marker puts in a list. */
const VERSION_2_IDS: readonly string[] = ["insights", "net_worth_trend", "spending_this_month", "month_budget", "upcoming_bills"];

/** A saved value, or null when it is not JSON. */
function parseSaved(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The version marker and widths saved beside the layout. A layout from before version 2 has none. A value that is
 * there but cannot be read still counts as version 2, since nothing older writes this key, so the order is left alone. */
async function loadCardSettings(): Promise<{ beforeV2: boolean; widths: CardWidths; details: CardDetails }> {
  const raw = await getProfileUiState("dashboard_card_settings");
  if (!raw) return { beforeV2: true, widths: {}, details: {} };
  const saved = parseSaved(raw) as { cards?: Record<string, { width?: CardWidth; detail?: unknown } | null> | null } | null;
  const widths: CardWidths = {};
  const details: CardDetails = {};
  for (const [id, card] of Object.entries(saved?.cards ?? {})) {
    widths[id as WidgetId] = card?.width;
    if (card?.detail === "full") details[id as WidgetId] = "full";
  }
  return { beforeV2: false, widths, details };
}

/** Was a per-viewer `localStorage` arrangement (like `loadNavOrder`/`theme` in App.tsx) until Phase E
 * Task 8's browser-state audit: an investment widget's id (`investment:<account name>`) embeds a
 * real account name, which is profile financial content, not a display choice — it can't sit in
 * global, unencrypted, cross-profile browser storage. Now a per-profile backend UI-state key, same
 * as `saved_filters`/`category_order`, so it shares their encryption, lock gating, and generation
 * guard. Drops any id from a future/older version of the catalog this build doesn't recognize,
 * rather than erroring. A saved layout from before the stat cards were split back out carries the
 * single legacy "stats" id — expanded in place into the 4 new ids so an upgrading user's arrangement
 * doesn't just lose its stat row; the later combined cards are split the same way (`upgradeLayoutIds`).
 * A saved list that is exactly an earlier default (`OLD_DEFAULT_LAYOUT_V1` before 1.3.0,
 * `OLD_DEFAULT_LAYOUT_V2` before Savings goals, `OLD_DEFAULT_LAYOUT_V3` before Safe to spend moved to
 * the top) comes back as the new `DEFAULT_LAYOUT`. */
async function loadWidgets(beforeV2: boolean): Promise<{ widgets: WidgetId[]; split?: CardWidths }> {
  const raw = await getProfileUiState("dashboard_layout");
  if (!raw) return { widgets: DEFAULT_LAYOUT };
  const parsed = parseSaved(raw);
  if (!Array.isArray(parsed)) return { widgets: DEFAULT_LAYOUT };
  // A person who removed every card meant it; only a list of cards this build does not know gives the default.
  if (parsed.length === 0) return { widgets: [] };
  const saved = parsed
    .flatMap((id): readonly unknown[] => (id === "stats" ? STAT_WIDGET_IDS : [id]))
    .filter((id): id is SavedWidgetId => isLegacyId(id) || isValidWidgetId(id));
  if (saved.length === 0) return { widgets: DEFAULT_LAYOUT };
  // Someone who never rearranged their Dashboard has the old default saved (the first save after
  // any change writes the whole list). They get the new order; it is saved the next time the
  // layout changes, not here. If they named that exact order as one of their own layouts, they
  // chose it, so it stays.
  const oldDefault = [OLD_DEFAULT_LAYOUT_V1, OLD_DEFAULT_LAYOUT_V2, OLD_DEFAULT_LAYOUT_V3].find((old) => sameOrder(saved, old));
  if (oldDefault) {
    const named = await readCustomLayoutPresets();
    if (!named.some((p) => sameOrder(p.widgets, upgradeLayoutIds(oldDefault, true)))) return { widgets: DEFAULT_LAYOUT };
  }
  // The marker is written after the list, so a first save that stopped half way left a new list without it.
  const widgets = upgradeLayoutIds(saved, beforeV2 && !saved.some((id) => VERSION_2_IDS.includes(id)));
  return { widgets, split: splitCardWidths(saved, widgets) };
}

/** The saved arrangement: which cards, in what order, and any widths of their own. A key that is missing or
 * unusable gives the default; `readFailed` means a read threw, and then the arrangement must not be saved. */
export async function loadDashboard(): Promise<{ widgets: WidgetId[]; widths: CardWidths; details: CardDetails; readFailed?: true }> {
  let readFailed: true | undefined;
  const failed = <T>(fallback: T) => () => {
    readFailed = true;
    return fallback;
  };
  const { beforeV2, widths, details } = await loadCardSettings().catch(
    failed({ beforeV2: false, widths: {} as CardWidths, details: {} as CardDetails }),
  );
  const { widgets, split } = await loadWidgets(beforeV2).catch(failed({ widgets: DEFAULT_LAYOUT, split: undefined }));
  return { widgets, widths: cardWidthsFor(widgets, { ...split, ...widths }), details: cardDetailsFor(widgets, details), readFailed };
}

/** `loadDashboard` for the app shell: also gives the profile generation read first, and the `owner` its saves pass
 * to `saveDashboard`. `ready` is waited for before reading. */
export function openDashboard(ready: () => Promise<unknown> = async () => {}) {
  const generation = getCurrentGeneration();
  const loaded = generation
    .catch(() => {})
    .then(ready)
    .catch(() => {}) // best effort, as for every other saved UI value
    .then(loadDashboard);
  return { generation, loaded, owner: saveOwner(generation, loaded) };
}

/** The order is its own key, so an older build still reads it; the card settings follow, carrying the version marker. */
export async function saveDashboard(widgets: WidgetId[], widths: CardWidths, owner: Promise<number>, details: CardDetails = {}): Promise<void> {
  try {
    const generation = await owner;
    await setProfileUiState("dashboard_layout", JSON.stringify(widgets), generation);
    const cards: Record<string, { width?: CardWidth; detail?: CardDetail }> = {};
    for (const [id, width] of Object.entries(cardWidthsFor(widgets, widths))) cards[id] = { width };
    for (const id of Object.keys(cardDetailsFor(widgets, details))) cards[id] = { ...cards[id], detail: "full" };
    await setProfileUiState("dashboard_card_settings", JSON.stringify({ version: 2, cards }), generation);
  } catch {
    // per-viewer preference only — fine to skip if the save fails
  }
}

/** A user-named arrangement, saved alongside the 3 built-in presets —
 * same idea as `SavedTransactionFilter` in App.tsx (a per-profile backend-stored
 * list keyed by name, where saving under a name already in use replaces
 * it rather than accumulating duplicates). Its dropdown `<option value>`
 * is `custom:${name}` — see `matchingLayoutPreset` below. */
export type SavedLayoutPreset = { name: string; widgets: WidgetId[]; version?: 2; widths?: CardWidths; details?: CardDetails };

/** The person's own layouts. Throws when the read does, so a caller that saves can tell that from "none". */
export async function readCustomLayoutPresets(): Promise<SavedLayoutPreset[]> {
  const raw = await getProfileUiState("dashboard_custom_layouts");
  if (!raw) return [];
  const parsed = parseSaved(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter(
      (p): p is SavedLayoutPreset =>
        !!p && typeof p === "object" && typeof (p as SavedLayoutPreset).name === "string" &&
        Array.isArray((p as SavedLayoutPreset).widgets),
    )
    .map((p) => {
      const widgets = upgradeLayoutIds(p.widgets, p.version !== 2);
      const widths = cardWidthsFor(widgets, { ...splitCardWidths(p.widgets, widgets), ...p.widths });
      const details = cardDetailsFor(widgets, p.details ?? {});
      return {
        name: p.name,
        widgets,
        ...(Object.keys(widths).length > 0 && { widths }),
        ...(Object.keys(details).length > 0 && { details }),
      };
    })
    .filter((p) => p.widgets.length > 0);
}

export const loadCustomLayoutPresets = (): Promise<SavedLayoutPreset[]> => readCustomLayoutPresets().catch(() => []);

/** `renameCategoryWatch` for every saved layout of the user's own (VS-46). Saves only when one changed. */
export async function renameCategoryWatchInPresets(oldName: string, newName: string, owner: Promise<number>): Promise<void> {
  const presets = await loadCustomLayoutPresets();
  const renamed = presets.map((p) => {
    const widgets = renameCategoryWatch(p.widgets, oldName, newName);
    if (widgets === p.widgets) return p;
    return { ...p, widgets, widths: renameCategoryWatchWidths(p.widgets, p.widths ?? {}, oldName, newName) };
  });
  if (renamed.some((p, i) => p !== presets[i])) await saveCustomLayoutPresets(renamed, owner);
}

export async function saveCustomLayoutPresets(presets: SavedLayoutPreset[], owner: Promise<number>): Promise<void> {
  try {
    const generation = await owner;
    await setProfileUiState("dashboard_custom_layouts", JSON.stringify(presets.map((p) => ({ ...p, version: 2 }))), generation);
  } catch {
    // per-viewer preference only — fine to skip if the save fails
  }
}

/** Which named preset (if any) the current layout exactly matches, by
 * order, contents and card widths — used to drive the Layout dropdown's selected value
 * and its "Custom (unsaved)" fallback. Purely derived from the layout
 * rather than tracked as its own piece of state, so there's no way for it
 * to drift out of sync with a hand-edited layout. Checks the 3 built-in
 * presets first, then any saved custom ones (returned as `custom:${name}`,
 * matching their dropdown `<option value>`). A built-in preset's widths are `LAYOUT_PRESET_WIDTHS`. */
export function matchingLayoutPreset(
  widgets: WidgetId[],
  widths: CardWidths,
  customPresets: SavedLayoutPreset[] = [],
  details: CardDetails = {},
): LayoutPresetKey | `custom:${string}` | "custom" {
  const matches = (preset: WidgetId[], presetWidths: CardWidths, presetDetails: CardDetails) =>
    sameOrder(widgets, preset) &&
    widgets.every((id) => cardWidth(id, widths) === cardWidth(id, presetWidths) && cardDetail(id, details) === cardDetail(id, presetDetails));
  for (const key of Object.keys(LAYOUT_PRESETS) as LayoutPresetKey[]) {
    if (matches(LAYOUT_PRESETS[key], LAYOUT_PRESET_WIDTHS[key] ?? {}, {})) return key;
  }
  for (const custom of customPresets) {
    if (matches(custom.widgets, custom.widths ?? {}, custom.details ?? {})) return `custom:${custom.name}`;
  }
  return "custom";
}
