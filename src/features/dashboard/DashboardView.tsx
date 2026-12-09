import { hiddenAccountCount } from "../../shared/lib/hiddenAccounts";
import "./DashboardCards.css";
import "./FirstRunChecklist.css";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { isPrivacyOn, subscribePrivacy } from "../../shared/lib/privacy";
import { Info, Leaf } from "lucide-react";
import { CategoryIcon, BucketIcon, BudgetGroupIcon, IconEntryGlyph, flatIconEntry } from "../../shared/ui/icons";
import type {
  BillAwareForecast,
  Account,
  AccountContributionDelta,
  Asset,
  Bucket,
  BudgetAlert,
  CashFlow,
  CategoryAmount,
  FamilyMember,
  Holding,
  Insight,
  NetWorthPoint,
  Recurring,
  RecurringMatch,
  Report,
  Transaction,
} from "../../shared/lib/types";
import { DonutChart, LineChart, ProgressRing, Sparkline, fmtMoneyShort } from "../../shared/ui/charts";
import { CategoryBars, type CategoryBarRow } from "../../shared/ui/CategoryBars";
import type { CashFlowTab } from "../reports/CashFlowView";
import type { ReportsTab } from "../reports/ReportsOverview";
import type { InvestmentsTab } from "../investments/InvestmentsView";
import { StatDetailPanel } from "../../shared/ui/StatDetailPanel";
import { formatAmount, formatDisplayDate, toLocalIsoDate } from "../../shared/lib/format";
import { groupOf, isOverdrawn, netWorthContribution, owedAmount } from "../../shared/lib/accountGroups";
import { netWorthByMember } from "../../shared/lib/memberBreakdowns";
import {
  cardWidth,
  cardWidthRules,
  cardWidthsFor,
  cardDetail,
  CARDS_WITH_DETAIL,
  cardDetailsFor,
  matchingLayoutPreset,
  parseWidgetId,
  widgetLabel,
  type CardDetail,
  type CardDetails,
  type CardWidth,
  type CardWidths,
  type FixedWidgetId,
  type WidgetId,
} from "../../shared/lib/dashboardLayout";
import { answerTransactionQuestion } from "../../transactionQa";
import { AskVaultCard, useAskVaultDraft } from "../../AskVaultCard";
import { prepareVendors } from "../../askVault/common/vendor";
import type { ParseContext } from "../../askVault/common/types";
import { ledgerSignature } from "../../askVault/common/ledgerSignature";
import { AccountWidget, BucketWidget, InvestmentWidget, WatchWidget } from "./PinnedWidgets";
import { categoryWatchTotals, usualMonth, watchFilterValues, watchHistory, watchMonths, watchTotals, type WatchTarget } from "./watchlist";
import { useDashboardLayoutCustomization } from "./useDashboardLayoutCustomization";
import { usePackedGrid } from "./usePackedGrid";
import { DashboardLayoutToolbar } from "./DashboardLayoutToolbar";
import { FirstRunChecklist } from "./FirstRunChecklist";
import { moveByStep, visiblePosition } from "./widgetOrder";
import { DashboardSortable, SortableCard, dragClasses } from "./DashboardSortable";
import { ReorderList, useNarrowWindow } from "./ReorderList";
import { ATTENTION_ACTION, attentionItems, type AttentionKind } from "./needsAttention";
import { effectiveBudget, monthElapsed } from "../../shared/lib/budgetPlan";
import { budgetGroupFillClass } from "../budgets/colourStatus";
import { SafeToSpendCard } from "./SafeToSpendCard";
import { CategorySpendDialog } from "../../shared/ui/CategorySpendDialog";
import { CATEGORY_COLORS, categoryColor } from "../../shared/ui/categoryPalette";
import { EVERYTHING_ELSE_KEY, biggestOneOff, foldSmallest, spendingSoFar } from "./spendingSoFar";
import { sumMoney } from "../../shared/lib/money";
import { describeBudgetAlerts, isUsedInFull } from "../budgets/budgetAlertText";
import { HelpLink } from "../../shared/ui/HelpLink";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import type { SavedTransactionFilter, Tab } from "../../shared/native/appTypes";
import type { RangePreset } from "../../shared/lib/reportRange";
import type { ReportSnapshot } from "../../shared/native/financialContracts";
import type { ComparisonsReport } from "../comparisons/types";
import { CARD_REGISTRY } from "./cards/registry";
import { OpenFullReport } from "./cards/OpenFullReport";
import type { CardContext, ReportTarget } from "./cards/types";

const WIDTH_LABELS: Record<CardWidth, string> = {
  3: "Quarter width",
  4: "One third width",
  6: "Half width",
  8: "Two thirds width",
  12: "Full width",
};

const DETAIL_LABELS: Record<CardDetail, string> = {
  summary: "Summary",
  full: "Full detail",
};

const GROUP_ORDER = ["income", "fixed", "flexible", "nonmonthly"] as const;
const GROUP_LABELS: Record<string, string> = {
  income: "Income",
  fixed: "Fixed Expenses",
  flexible: "Flexible Spending",
  nonmonthly: "Non-Monthly",
};

type StatKey = "networth" | "cash" | "debt" | "investments";

const STAT_LABELS: Record<StatKey, string> = {
  networth: "Net Worth",
  cash: "Cash",
  debt: "Debt",
  investments: "Investments",
};

const STAT_KEY_BY_WIDGET: Partial<Record<WidgetId, StatKey>> = {
  stat_net_worth: "networth",
  stat_cash: "cash",
  stat_debt: "debt",
  stat_investments: "investments",
};

/** Every widget rendered as a small `.stat`-styled tile rather than a report card — the 4 stat cards
 * plus any pinned account/bucket/investment-account/watch widget. A contiguous run of them is followed
 * by the hidden-accounts note and the stat detail panel. */
function isCompactWidget(id: WidgetId): boolean {
  return id in STAT_KEY_BY_WIDGET || id.startsWith("account:") || id.startsWith("bucket:") || id.startsWith("investment:") || id.startsWith("watch:");
}

/** "$1,500" for a figure on the spending and goals cards: whole dollars read better in a narrow row. */
const wholeDollars = (amount: number) => {
  const dollars = Math.round(amount);
  return `${dollars < 0 ? "-" : ""}$${Math.abs(dollars).toLocaleString("en-US")}`;
};


/** VS-60: a tile figure too wide for its tile may break only after a thousands comma, never inside a digit
  group ("-$9,999,999,00" / "2.99" read as two numbers). The text itself is unchanged. */
function TileAmount({ text }: { text: string }) {
  // Hide amounts masks one text node at a time, so while it is on the figure must be a single node.
  const hidden = useSyncExternalStore(subscribePrivacy, isPrivacyOn, () => false);
  if (hidden) return <>{text}</>;
  return <>{text.split(",").map((part, i) => <Fragment key={i}>{i > 0 && <>,<wbr /></>}{part}</Fragment>)}</>;
}
export function DashboardView({
  accounts,
  netWorthHistory,
  accountContributionDeltas,
  spendingThisMonth,
  report,
  recurring,
  recurringMatches,
  monthReviewOffer,
  onOpenMonthReview,
  transactions,
  budgetAlerts,
  insights,
  avgMonthlySpend,
  enoughHistory = true,
  assetsTotal,
  assets,
  holdings,
  familyMembers,
  buckets,
  categories,
  categoryIconMap,
  topCategoriesData,
  topMerchantsMonth,
  layoutWidgets,
  cardWidths,
  cardDetails,
  onSetLayoutWidgets,
  onSetLayout,
  onOpenAddWidget,
  onOpenTransactions,
  onOpenRecurring,
  onOpenBudget,
  onOpenCashFlow,
  onOpenInvestments,
  onOpenReports,
  onOpenAccounts,
  onOpenIdleAccounts,
  onOpenBuckets,
  onOpenUncategorized,
  onOpenLedgerFiltered,
  tags,
  savedFilters = [],
  savedFiltersLoaded = false,
  watchCategoryHistory = null,
  onOpenWatch,
  safeToSpendForecast,
  safeToSpendEnabled,
  onAddTransaction,
  onAddAccount,
  onOpenHelp,
  reportsPreset = "last_6",
  reportSnapshot = null,
  reportSnapshotLoading = false,
  comparisons = null,
  reportSnapshotFailed = false,
  comparisonsFailed = false,
  onOpenReport = () => {},
}: {
  accounts: Account[];
  netWorthHistory: NetWorthPoint[];
  /** Per-account "what changed" behind each stat card's own trend, spanning
   * the same two dates the sparkline/delta above it covers (see App.tsx's
   * `refreshDashboard`) — lets the Debt tile explain *which* account moved,
   * not just that the total did. */
  accountContributionDeltas: AccountContributionDelta[];
  spendingThisMonth: CategoryAmount[];
  report: Report | null;
  recurring: Recurring[];
  /** How each recurring item lines up with real charges (paid / missed / price change). */
  recurringMatches: RecurringMatch[];
  /** Last month, while its end-of-month review is still on offer (see `monthReviewDue`). */
  monthReviewOffer: { year: number; month: number; label: string } | null;
  onOpenMonthReview: (year: number, month: number) => void;
  transactions: Transaction[];
  budgetAlerts: BudgetAlert[];
  insights: Insight[];
  /** Average of actual spend (money out only) over the trailing ~90 days,
   * as a decimal string straight from the backend — powers the runway
   * stat below ("liquid savings ÷ average monthly spend"). */
  avgMonthlySpend: string;
  /** At least 14 days of transactions exist. Under that the average above is 0 and the runway card says so. */
  enoughHistory?: boolean;
  /** Total value of manually-tracked assets (Property & Valuables, see the
   * Reports tab) — folded into the *current* Net Worth figure shown here,
   * but deliberately not part of `netWorthHistory`'s trend line (an asset
   * carries only a current value, no history — see `total_assets_value` in
   * the core crate for the full reasoning). */
  assetsTotal: number;
  /** Only needed for the "Net worth by member" pinned-report widget, same
   * data `netWorthByMember` already reduces on the Reports tab. */
  assets: Asset[];
  /** Only needed for the "Allocation" pinned-report widget. Already fetched
   * unconditionally at launch (see App.tsx), so pinning it costs no extra
   * request. */
  holdings: Holding[];
  familyMembers: FamilyMember[];
  /** Only needed for "Ask the Vault" (see transactionQa.ts) — bucket-progress
   * questions ("how much have I saved toward vacation"). */
  buckets: Bucket[];
  /** Only needed for "Ask the Vault" (see transactionQa.ts) — matching a
   * question's category phrase against the app's real, user-curated
   * category names. */
  categories: string[];
  /** Name → explicit icon override, for every `<CategoryIcon>` rendered on
   * this page — see App.tsx's `categoryIconMap`. */
  categoryIconMap: Record<string, string | null>;
  /** Only needed for the "Top merchants" pinned-report widget — App.tsx
   * fetches this (for whatever month Cash Flow's own "Top merchants" last
   * looked at, defaulting to the current month) whenever this widget is on
   * the layout, mirroring the existing tab-scoped fetch pattern. */
  topCategoriesData: CashFlow | null;
  /** The month `topCategoriesData` is for, when it is not the current one. */
  topMerchantsMonth?: { year: number; month: number } | null;
  /** The Dashboard's current widget arrangement, persisted client-side
   * (see dashboardLayout.ts) — not app data, so it isn't fetched from the
   * backend or shared between profiles. */
  layoutWidgets: WidgetId[];
  /** Cards with a width of their own; the rest are at their default width. */
  cardWidths: CardWidths;
  /** Which cards are shown at Full detail; a card not named reads as its Summary. */
  cardDetails?: CardDetails;
  /** A change of order or contents; each card keeps its width. */
  onSetLayoutWidgets: (widgets: WidgetId[]) => void;
  /** A whole layout with its widths, as applied from the Layout menu. */
  onSetLayout: (widgets: WidgetId[], widths: CardWidths, details?: CardDetails) => void;
  onOpenAddWidget: () => void;
  /** "Recent transactions"/"Upcoming bills" rows drill into the Transactions/
   * Recurring tab — no filter passed along, matching every other tab
   * switch in this app (simplest useful version, not trying to pre-filter
   * the destination tab down to just that one row). */
  onOpenTransactions: () => void;
  onOpenRecurring: () => void;
  onOpenBudget: () => void;
  onOpenCashFlow: (tab?: CashFlowTab) => void;
  onOpenInvestments: (tab?: InvestmentsTab) => void;
  onOpenReports: (tab?: ReportsTab) => void;
  onOpenAccounts: () => void;
  /** Opens Accounts listing only the accounts that have gone quiet (the To do "Check accounts" row). Falls back to `onOpenAccounts`. */
  onOpenIdleAccounts?: () => void;
  onOpenBuckets: () => void;
  /** Opens Transactions already filtered to just the uncategorized ones. */
  onOpenUncategorized: () => void;
  /** Opens Transactions filtered to one category, some accounts and a date range (from an Ask the Vault answer). */
  onOpenLedgerFiltered?: (filter: { category: string; accountIds: number[]; from: string; to: string }) => void;
  /** Every tag in the profile, to tell when a watched tag is gone (VS-46); left out, no tag is called gone. */
  tags?: string[];
  /** Saved Transactions filters, for watch tiles on a saved filter (VS-46), and whether they have loaded yet. */
  savedFilters?: SavedTransactionFilter[];
  savedFiltersLoaded?: boolean;
  /** Budget's per-category spending for each of the 3 full months before this one, newest first, for category
   * watch tiles' usual month (VS-46). `null` until App.tsx has fetched it. */
  watchCategoryHistory?: CategoryAmount[][] | null;
  /** A watch tile's "See this month's transactions" (VS-46). */
  onOpenWatch?: (target: WatchTarget) => void;
  /** The bill-aware forecast the "Safe to spend" widget counts down with —
   * `null` until it loads. */
  safeToSpendForecast: BillAwareForecast | null;
  safeToSpendEnabled: boolean;
  /** The title row's page actions — same triggers the Transactions toolbar's "Add
   * transaction" button and Accounts' "Add account" button already use. */
  onAddTransaction: () => void;
  onAddAccount: () => void;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  /** What the Reports cards are drawn from (VS-118): the range Reports last used, its data, and how a card's
   * "Open full report" link reaches its page. */
  reportsPreset?: RangePreset;
  reportSnapshot?: ReportSnapshot | null;
  reportSnapshotLoading?: boolean;
  comparisons?: ComparisonsReport | null;
  reportSnapshotFailed?: boolean;
  comparisonsFailed?: boolean;
  onOpenReport?: (target: ReportTarget) => void;
}) {
  const [expandedStat, setExpandedStat] = useState<StatKey | null>(null);
  const [selectedSpendCategory, setSelectedSpendCategory] = useState<string | null>(null);
  useEffect(() => setSelectedSpendCategory(null), [spendingThisMonth]);
  // "Everything else (n)" opens the folded rows in place.
  const [showAllSpending, setShowAllSpending] = useState(false);
  const [showBudgetAlerts, setShowBudgetAlerts] = useState(false);

  const layout = useDashboardLayoutCustomization(layoutWidgets, cardWidths, cardDetails);
  const { customizeMode, customPresets } = layout;
  // At a narrow window, Customize shows a list of buttons in place of the cards (VS-151); dragging is off then.
  const narrowWindow = useNarrowWindow();
  const showReorderList = customizeMode && narrowWindow;
  // Spoken after every move so a screen reader hears where the widget went.
  const [layoutAnnouncement, setLayoutAnnouncement] = useState("");
  // Bumped on every move so the same message twice in a row still replaces the text node and is spoken again.
  const [layoutAnnouncementCount, setLayoutAnnouncementCount] = useState(0);
  useEffect(() => {
    if (!customizeMode) setLayoutAnnouncement("");
  }, [customizeMode]);

  const checklistSteps = [
    { done: accounts.length > 0, label: "Add an account", detail: "Checking, savings, credit card — whatever you track.", onClick: onAddAccount },
    { done: transactions.length > 0, label: "Import or add transactions", detail: "Import a CSV from your bank, or add one by hand.", onClick: onOpenTransactions },
    { done: (report?.budget_actuals.length ?? 0) > 0, label: "Set up your budget", detail: "Give at least one category a monthly amount.", onClick: onOpenBudget },
  ];

  const netWorth = netWorthHistory.length ? parseFloat(netWorthHistory[netWorthHistory.length - 1].value) : 0;
  // The trend delta stays purely history-based (comparing two points on the
  // same series); only the headline figure below folds in assetsTotal,
  // since the trend line itself doesn't include it.
  const netWorthDelta = netWorthHistory.length ? netWorth - parseFloat(netWorthHistory[0].value) : 0;
  const netWorthWithAssets = netWorth + assetsTotal;
  // A new profile's history is a run of zeros, not an empty list.
  const noTrend = accounts.length === 0 || netWorthHistory.every((p) => parseFloat(p.value) === 0);

  // Ask the Vault: what the question parser may know. Built when a question is asked, so today's date is current.
  // Built once per loaded list, so a large ledger is not walked again for every question.
  const askMerchants = useMemo(() => transactions.map((t) => t.description), [transactions]);
  const [preparedAskMerchants, setPreparedAskMerchants] = useState<readonly string[] | null>(null);
  useEffect(() => {
    const preparation = new AbortController();
    void prepareVendors(askMerchants, preparation.signal).then(ready => {
      if (ready && !preparation.signal.aborted) setPreparedAskMerchants(askMerchants);
    });
    return () => preparation.abort();
  }, [askMerchants]);
  const askHistoryStart = useMemo(() => {
    let earliest: string | undefined;
    for (const t of transactions) if (earliest === undefined || t.date < earliest) earliest = t.date;
    return earliest;
  }, [transactions]);
  const getAskContext = useCallback(
    (): ParseContext => ({
      today: toLocalIsoDate(),
      categories,
      accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
      // Lets the card claim a retirement question that names an investment account. Never authorization: the native roster is read first.
      investmentAccounts: accounts.filter((a) => groupOf(a.account_type) === "investment").map((a) => ({ id: a.id, name: a.name })),
      merchants: askMerchants,
      members: familyMembers.map((m) => m.name),
      familyMembers: familyMembers.map(({ id, name }) => ({ id, name })),
      historyStart: askHistoryStart,
    }),
    [askMerchants, askHistoryStart, categories, accounts, familyMembers],
  );
  const legacyAsk = useCallback(
    (question: string) =>
      answerTransactionQuestion(question, { transactions, categories, accounts, buckets, recurring, avgMonthlySpend, today: new Date() }),
    [transactions, categories, accounts, buckets, recurring, avgMonthlySpend],
  );
  // An answer is retired only when the data it came from really changed, not on every reload of the list.
  const askDataKey = useMemo(() => JSON.stringify([ledgerSignature(transactions), familyMembers.map(({ id, name }) => [id, name])]), [transactions, familyMembers]);
  const accountNames = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const cashAccounts = useMemo(() => accounts.filter((a) => groupOf(a.account_type) === "cash"), [accounts]);
  const debtAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        const group = groupOf(a.account_type);
        return group === "credit" || group === "loan";
      }),
    [accounts],
  );
  const investmentAccounts = useMemo(
    () => accounts.filter((a) => groupOf(a.account_type) === "investment"),
    [accounts],
  );

  const hiddenCount = hiddenAccountCount(accounts);
  const cash = cashAccounts.reduce((s, a) => s + netWorthContribution(a), 0);
  const debt = debtAccounts.reduce((s, a) => s + netWorthContribution(a), 0);
  const investments = investmentAccounts.reduce((s, a) => s + netWorthContribution(a), 0);

  // "Months of expenses covered by liquid savings" — null when there's no
  // spend history to divide by yet (a brand-new file), rather than a
  // misleading Infinity/0. Ring visualization caps at 6 months (a common
  // emergency-fund benchmark) = a full ring; the number itself is never
  // clamped, so "12.4 months" still reads correctly past that point.
  const avgSpendNum = parseFloat(avgMonthlySpend);
  const monthsOfRunway = avgSpendNum > 0 ? cash / avgSpendNum : null;
  const runwayPct = monthsOfRunway !== null ? Math.min(100, Math.max(0, (monthsOfRunway / 6) * 100)) : 0;

  // Per-stat sparklines/deltas, straight off the same trailing-months
  // series the big Net worth trend chart uses — real history, not a
  // fabricated illustration, and shared across all four stat cards
  // instead of a separate fetch per group.
  const cashSpark = netWorthHistory.map((p) => parseFloat(p.cash));
  // `p.debt` is negative-signed (see `netWorthContribution` — it's a
  // contribution to net worth, so a bigger debt subtracts more). Flipped
  // here to a plain positive "amount owed" magnitude so the sparkline and
  // the delta arrow below move the way paying off a debt actually feels —
  // the line descends and the arrow points down as the balance shrinks,
  // not up (up/positive is reserved for net worth, cash, and investments
  // actually growing, which is the opposite of what a shrinking debt is).
  const debtSpark = netWorthHistory.map((p) => -parseFloat(p.debt));
  const investmentsSpark = netWorthHistory.map((p) => parseFloat(p.investments));
  const netWorthSpark = netWorthHistory.map((p) => parseFloat(p.value));
  const cashDelta = cashSpark.length ? cashSpark[cashSpark.length - 1] - cashSpark[0] : 0;
  const debtDelta = debtSpark.length ? debtSpark[debtSpark.length - 1] - debtSpark[0] : 0;
  // Now that `debtSpark` is an owed-amount magnitude, a negative debtDelta
  // means the balance shrank — debt actually went DOWN, which is good news
  // and should read as good news (green, ▼), not the alarm color/arrow a
  // merely nonzero balance would otherwise get below.
  const debtTrendingDown = netWorthHistory.length > 1 && debtDelta < 0;
  // Owing money is not by itself something to fix (s4), so only debt that grew gets the warning
  // icon and the red trend line. The amount itself always stays neutral.
  const debtGrowing = netWorthHistory.length > 1 && debtDelta > 0;
  // Budgets used exactly in full are done, not a warning (s4), so on their own they get a quiet banner.
  const allAlertsUsedInFull = budgetAlerts.every(isUsedInFull);
  const investmentsDelta = investmentsSpark.length ? investmentsSpark[investmentsSpark.length - 1] - investmentsSpark[0] : 0;
  const monthsSpan = netWorthHistory.length;

  // Red only for a balance below zero (s4), not for what's owed on a card or loan.
  const breakdowns: Record<StatKey, { name: string; amount: number; flag?: boolean }[]> = useMemo(() => {
    const row = (a: Account) => ({ name: a.name, amount: netWorthContribution(a), flag: isOverdrawn(a) });
    return {
      networth: [...accounts.map(row), ...(assetsTotal !== 0 ? [{ name: "Property and valuables", amount: assetsTotal }] : [])],
      cash: cashAccounts.map(row),
      debt: debtAccounts.map(row),
      investments: investmentAccounts.map(row),
    };
  }, [accounts, assetsTotal, cashAccounts, debtAccounts, investmentAccounts]);

  // "What changed" rows for each stat card's own detail panel — which
  // account(s) actually drove the trend shown above, not just the total.
  // Sorted by size of the move, capped at 5 like every other Dashboard
  // list. `toRows` covers Net Worth (every account) and each group's own
  // filtered slice; `sign` flips Debt to the same "amount owed" magnitude
  // debtSpark/debtDelta use above, since a growing loan balance should
  // read as a positive change (bad), not the negative net-worth-
  // contribution delta it actually is.
  const changeBreakdowns: Record<StatKey, { name: string; delta: number }[]> = useMemo(() => {
    const toRows = (deltas: AccountContributionDelta[], sign = 1) =>
      deltas
        .map((d) => ({ name: d.name, delta: sign * parseFloat(d.delta) }))
        .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
        .slice(0, 5);
    return {
      networth: toRows(accountContributionDeltas),
      cash: toRows(accountContributionDeltas.filter((d) => d.group === "cash")),
      debt: toRows(accountContributionDeltas.filter((d) => d.group === "credit" || d.group === "loan"), -1),
      investments: toRows(accountContributionDeltas.filter((d) => d.group === "investment")),
    };
  }, [accountContributionDeltas]);
  // Which arrow direction reads as "good" for each card's change rows —
  // inverted for Debt, same as debtTrendingDown/debtSpark above.
  const changeGoodDirection: Record<StatKey, "up" | "down"> = {
    networth: "up",
    cash: "up",
    debt: "down",
    investments: "up",
  };

  function toggleStat(key: StatKey) {
    setExpandedStat((prev) => (prev === key ? null : key));
  }

  // "Spending in <month> so far": this month's rows are the backend's own figures; the same days of last
  // month and the biggest one-off charge come from the transaction list (see spendingSoFar.ts).
  const spending = useMemo(() => {
    const today = new Date();
    const so = spendingSoFar({ spendingThisMonth, transactions, today });
    return { ...so, biggest: biggestOneOff({ transactions, recurring, today }) };
  }, [spendingThisMonth, transactions, recurring]);
  const spendingRows: CategoryBarRow[] = useMemo(() => {
    const shown = showAllSpending ? spending.rows : foldSmallest(spending.rows);
    return shown.map((r, i) => {
      const change = r.amount - r.previous;
      const folded = r.key === EVERYTHING_ELSE_KEY;
      return {
        key: r.key,
        label: r.label,
        amount: r.amount,
        color: folded ? "var(--text-muted)" : categoryColor(i),
        icon: folded ? <span className="category-legend-icon" aria-hidden="true" /> : <CategoryIcon category={r.key} iconKey={categoryIconMap[r.key] ?? null} className="category-legend-icon" />,
        note:
          Math.abs(change) < 1 ? (
            "same"
          ) : (
            <>
              <span aria-hidden="true">{change > 0 ? "▲" : "▼"}</span>
              <span className="sr-only">{change > 0 ? "up " : "down "}</span> {wholeDollars(Math.abs(change))}
            </>
          ),
        noteTone: Math.abs(change) < 1 ? undefined : change > 0 ? "bad" : "good",
      } satisfies CategoryBarRow;
    });
  }, [spending.rows, showAllSpending, categoryIconMap]);

  const upcoming = useMemo(
    () =>
      recurring
        .filter((r) => parseFloat(r.amount) < 0)
        .slice()
        .sort((a, b) => (a.next_date < b.next_date ? -1 : 1))
        .slice(0, 5),
    [recurring],
  );

  // Sorts the *entire* transaction list just to take the top 8 — the most
  // expensive of this file's derived values for a multi-year history, and
  // one with no dependency on which widgets are even on the layout, so
  // memoizing it is a pure win with no tradeoff.
  const recent = useMemo(
    () =>
      transactions
        .slice()
        .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id))
        .slice(0, 8),
    [transactions],
  );

  // Pinned-report widgets — condensed, read-only summaries of the same
  // sections that live on Cash Flow/Investments/Reports, each linking back
  // to the real tab rather than duplicating its full interactive controls.
  const topMerchantsList = (topCategoriesData?.top_merchants ?? []).slice(0, 5);
  const maxTopMerchant = topMerchantsList.length ? Math.max(...topMerchantsList.map((m) => parseFloat(m.amount))) : 0;
  const otherMerchantsMonth = topMerchantsMonth
    ? new Date(topMerchantsMonth.year, topMerchantsMonth.month - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : null;

  const payoffDebtAccounts = useMemo(
    () =>
      accounts.filter((a) => {
        const g = groupOf(a.account_type);
        return (g === "credit" || g === "loan") && owedAmount(a) > 0 && !a.excluded_from_debt_payoff;
      }),
    [accounts],
  );
  const totalOwed = payoffDebtAccounts.reduce((s, a) => s + owedAmount(a), 0);

  const allocationData = useMemo(() => {
    const holdingsByClass = new Map<string, number>();
    for (const h of holdings) {
      const key = h.asset_class ?? "Other";
      holdingsByClass.set(key, (holdingsByClass.get(key) ?? 0) + parseFloat(h.value));
    }
    return Array.from(holdingsByClass.entries()).map(([label, value], i) => ({
      label,
      value,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
    }));
  }, [holdings]);
  const allocationTotal = allocationData.reduce((s, d) => s + d.value, 0);

  const netWorthByMemberRows = useMemo(() => netWorthByMember(accounts, assets), [accounts, assets]);

  // Every widget's content, keyed by id — the layout array below just
  // decides which of these render, and in what order. Wrapping each
  // existing section here (unchanged) rather than restructuring them is
  // deliberate: the customization system should only ever reorder/hide
  // widgets, never change what's inside one.
  // The card's rows are actions, not just facts — each one lands on the
  // screen where the thing can actually be fixed.
  const attention = attentionItems({ transactions, recurring, accounts, today: new Date(), recurringMatches, monthReview: monthReviewOffer });
  function openAttention(kind: AttentionKind) {
    if (kind === "month_review") {
      if (monthReviewOffer) onOpenMonthReview(monthReviewOffer.year, monthReviewOffer.month);
    } else if (kind === "uncategorized") onOpenUncategorized();
    else if (kind === "bills_due" || kind === "bills_missed" || kind === "price_changes") onOpenRecurring();
    else if (kind === "stale_accounts") (onOpenIdleAccounts ?? onOpenAccounts)();
    else onOpenAccounts();
  }


  const widgetContent: Partial<Record<FixedWidgetId, React.ReactNode>> = {
    stat_net_worth: (
      <button
        type="button"
        className={
          expandedStat === "networth"
            ? "stat stat-hero tint-accent stat-clickable stat-expanded"
            : "stat stat-hero tint-accent stat-clickable"
        }
        onClick={() => toggleStat("networth")}
      >
        <div className="stat-top">
          <span className="mini-ico mini-ico-plain">
            <IconEntryGlyph entry={flatIconEntry("net-worth-dash")} />
          </span>
          <span className="stat-label">Net Worth</span>
        </div>
        <span className="stat-value"><TileAmount text={formatAmount(netWorthWithAssets)} /></span>
        {monthsSpan > 1 && (
          <span className={netWorthDelta >= 0 ? "stat-delta up" : "stat-delta down"}>
            {netWorthDelta >= 0 ? "▲" : "▼"} {fmtMoneyShort(Math.abs(netWorthDelta))} over {monthsSpan}mo
          </span>
        )}
        <Sparkline points={netWorthSpark} color="var(--accent)" width={160} fluid />
      </button>
    ),

    stat_cash: (
      <button
        type="button"
        className={
          expandedStat === "cash" ? "stat stat-hero tint-blue stat-clickable stat-expanded" : "stat stat-hero tint-blue stat-clickable"
        }
        onClick={() => toggleStat("cash")}
      >
        <div className="stat-top">
          <span className="mini-ico mini-ico-plain">
            <IconEntryGlyph entry={flatIconEntry("cash-dash")} />
          </span>
          <span className="stat-label">Cash</span>
        </div>
        <span className="stat-value"><TileAmount text={formatAmount(cash)} /></span>
        {monthsSpan > 1 && (
          <span className={cashDelta >= 0 ? "stat-delta up" : "stat-delta down"}>
            {cashDelta >= 0 ? "▲" : "▼"} {fmtMoneyShort(Math.abs(cashDelta))} over {monthsSpan}mo
          </span>
        )}
        <Sparkline points={cashSpark} color="var(--info)" width={160} fluid />
      </button>
    ),

    stat_debt: (
      <button
        type="button"
        className={
          expandedStat === "debt" ? "stat stat-hero tint-neutral stat-clickable stat-expanded" : "stat stat-hero tint-neutral stat-clickable"
        }
        onClick={() => toggleStat("debt")}
        data-stat="debt"
      >
        <div className="stat-top">
          <span className="mini-ico mini-ico-plain" data-debt-icon={debtGrowing ? "warning" : "debt"}>
            <IconEntryGlyph entry={flatIconEntry(debtGrowing ? "warning-icon" : "debt-dash")} />
          </span>
          <span className="stat-label">Debt</span>
        </div>
        <span className="stat-value"><TileAmount text={formatAmount(debt)} /></span>
        {monthsSpan > 1 && (
          <span className={debtDelta <= 0 ? "stat-delta up" : "stat-delta down"}>
            {debtDelta <= 0 ? "▼" : "▲"} {fmtMoneyShort(Math.abs(debtDelta))} over {monthsSpan}mo
          </span>
        )}
        <Sparkline
          points={debtSpark}
          color={debtGrowing ? "var(--negative)" : debtTrendingDown ? "var(--positive)" : "var(--text-muted)"}
          width={160}
          fluid
        />
      </button>
    ),

    stat_investments: (
      <button
        type="button"
        className={
          expandedStat === "investments"
            ? "stat stat-hero tint-purple stat-clickable stat-expanded"
            : "stat stat-hero tint-purple stat-clickable"
        }
        onClick={() => toggleStat("investments")}
      >
        <div className="stat-top">
          {/* Same full-color illustration style as the other three stat cards (QA L4). */}
          <span className="mini-ico mini-ico-plain">
            <IconEntryGlyph entry={flatIconEntry("investment-acct")} />
          </span>
          <span className="stat-label">Investments</span>
        </div>
        <span className="stat-value"><TileAmount text={formatAmount(investments)} /></span>
        {monthsSpan > 1 && (
          <span className={investmentsDelta >= 0 ? "stat-delta up" : "stat-delta down"}>
            {investmentsDelta >= 0 ? "▲" : "▼"} {fmtMoneyShort(Math.abs(investmentsDelta))} over {monthsSpan}mo
          </span>
        )}
        <Sparkline points={investmentsSpark} color="var(--cat-4)" width={160} fluid />
      </button>
    ),

    runway: !enoughHistory ? (
      <div className="card runway-card" data-runway-waiting>
        <p className="modal-message-secondary">Not enough history yet. Cash runway shows once you have 2 weeks of transactions.</p>
      </div>
    ) : monthsOfRunway === null ? (
      <div className="card runway-card">
        <p className="modal-message-secondary">No spending in the last 90 days, so there is no cash runway to show yet.</p>
      </div>
    ) : (
      <div className="card runway-card">
        <div className="runway-ring">
          <ProgressRing pct={runwayPct} size={64} stroke={7} ariaLabel={`${monthsOfRunway.toFixed(1)} months of a 6-month goal`} />
          <span className="runway-goal">Goal: 6 months</span>
        </div>
        <div>
          <p className="runway-headline">
            <span className="stat-value">{monthsOfRunway.toFixed(1)}</span> months of expenses covered
          </p>
          <p className="modal-message-secondary">
            {fmtMoneyShort(cash)} in cash and savings ÷ {fmtMoneyShort(avgSpendNum)} a month in average spending (last 90
            days).
          </p>
        </div>
      </div>
    ),

    safe_to_spend: safeToSpendEnabled && safeToSpendForecast && <SafeToSpendCard forecast={safeToSpendForecast} onOpenRecurring={onOpenRecurring} />,

    needs_a_look: (
      <>
        {attention.length > 0 && (
          <div className="card">
            <div className="card-head">
              <span className="reports-section-title">To do</span>
            </div>
            <ul className="todo-list">
              {attention.map((item) => (
                <li key={item.kind}>
                  <button type="button" className="todo-row" onClick={() => openAttention(item.kind)}>
                    <span className="todo-count">{item.count}</span>
                    <span className="todo-text">
                      {item.label}
                      {item.detail && <span className="todo-detail"> — {item.detail}</span>}
                    </span>
                    <span className="todo-action">{ATTENTION_ACTION[item.kind]}</span>
                    <span className="todo-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {attention.length === 0 && budgetAlerts.length === 0 && (
          <div className="card">
            <div className="card-head">
              <span className="reports-section-title">To do</span>
            </div>
            <p className="empty-state">Nothing to do right now.</p>
          </div>
        )}
        {budgetAlerts.length > 0 && (
          <button
            type="button"
            className={allAlertsUsedInFull ? "budget-alert-banner budget-alert-banner-done" : "budget-alert-banner"}
            onClick={() => setShowBudgetAlerts((v) => !v)}
          >
            {!allAlertsUsedInFull && <IconEntryGlyph entry={flatIconEntry("warning-icon")} className="budget-alert-icon" />}
            <span>{describeBudgetAlerts(budgetAlerts)}</span>
          </button>
        )}
        <StatDetailPanel
          isOpen={showBudgetAlerts}
          title={showBudgetAlerts ? "this month's budget alerts" : null}
          rows={
            showBudgetAlerts
              ? budgetAlerts.map((a) => ({ name: a.category, amount: parseFloat(a.budgeted) - parseFloat(a.actual) }))
              : null
          }
          emptyMessage="Nothing to flag."
          onClose={() => setShowBudgetAlerts(false)}
        />
      </>
    ),

    insights: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Insights</span>
        </div>
        {insights.length > 0 ? (
          <ul className="insights-list">
            {insights.map((insight, i) => (
              <li key={i} className={`insight-row insight-${insight.severity}`}>
                {insight.severity === "warning" ? (
                  <IconEntryGlyph entry={flatIconEntry("warning-icon")} className="insight-icon" />
                ) : insight.severity === "positive" ? (
                  <Leaf className="insight-icon" aria-hidden="true" />
                ) : (
                  <Info className="insight-icon" aria-hidden="true" />
                )}
                <span className={`confidence-badge insight-badge-${insight.severity}`}>{insight.severity}</span>
                <span>{insight.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">No insights yet.</p>
        )}
      </div>
    ),

    net_worth_trend: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Net worth trend</span>
        </div>
        <LineChart
          points={noTrend ? [] : netWorthHistory.map((p) => ({ label: p.month_label, value: parseFloat(p.value) }))}
          height={210}
          caption="Net worth by month"
          emptyText="Your net worth trend fills in as the months go by."
        />
        {!noTrend && (
          <p className="account-col" style={{ marginTop: 8 }}>
            {netWorthDelta >= 0 ? "▲" : "▼"} {fmtMoneyShort(Math.abs(netWorthDelta))} over this period
          </p>
        )}
        {assetsTotal !== 0 && (
          <p className="modal-message-secondary" style={{ marginTop: 4 }}>
            This trend does not include property and valuables. Their current value is included in the net worth above.
          </p>
        )}
      </div>
    ),

    spending_this_month: (
      <div className="card dashboard-spending" data-spending-so-far>
        <div className="card-head">
          <span className="reports-section-title">{spending.title}</span>
          {spending.total > 0 && <span className="account-col">{wholeDollars(spending.total)} spent</span>}
        </div>
        <p className="modal-message-secondary dashboard-spending-sub">{spending.subtitle}</p>
        {spending.rows.length > 0 ? (
          <>
            <CategoryBars
              rows={spendingRows}
              caption="Spending this month by category, largest first"
              format={wholeDollars}
              onSelect={(key) => (key === EVERYTHING_ELSE_KEY ? setShowAllSpending(true) : setSelectedSpendCategory(key))}
            />
            {showAllSpending && spending.rows.length > 8 && (
              <button type="button" className="recent-see-all" onClick={() => setShowAllSpending(false)}>
                Show fewer
              </button>
            )}
            {spending.biggest && (
              <p className="modal-message-secondary dashboard-spending-big" data-biggest-one-off>
                Biggest one-off cost: <b>{spending.biggest.description}</b>, {wholeDollars(spending.biggest.amount)} on {formatDisplayDate(spending.biggest.date)}
                {spending.biggest.category ? ` (${spending.biggest.category})` : ""}.
              </p>
            )}
          </>
        ) : (
          <p className="empty-state">No spending yet this month.</p>
        )}
        {selectedSpendCategory && <CategorySpendDialog category={selectedSpendCategory} year={new Date().getFullYear()} month={new Date().getMonth() + 1} onClose={() => setSelectedSpendCategory(null)} />}
      </div>
    ),

    month_budget: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">{report?.month_label ?? "This month"}'s budget</span>
        </div>
        {GROUP_ORDER.map((group) => {
          const lines = (report?.budget_actuals ?? []).filter((b) => b.budget_group === group);
          if (lines.length === 0) return null;
          const budgeted = lines.reduce((s, b) => s + effectiveBudget(b), 0);
          const actual = sumMoney(lines.map((b) => b.actual));
          const pct = budgeted ? Math.min(100, (actual / budgeted) * 100) : 0;
          // The same colour rule as the Budget page: income still arriving is neutral, not red. This
          // card always shows the current month.
          const today = new Date();
          const elapsed = monthElapsed(today.getFullYear(), today.getMonth() + 1, today);
          const fillClass = budgetGroupFillClass(group, actual, budgeted, elapsed?.fraction ?? 0, "current");
          return (
            <div
              key={group}
              data-dashboard-budget-group={group}
              className="clickable-row"
              style={{ marginBottom: 14, padding: 4, borderRadius: 6 }}
              onClick={onOpenBudget}
              title="Go to the Budget tab"
            >
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: 6 }}>
                <span className="cell-with-icon" style={{ fontWeight: 600 }}>
                  <BudgetGroupIcon group={group} className="category-legend-icon" />
                  {GROUP_LABELS[group]}
                </span>
                <span className="account-col">
                  {formatAmount(actual)} of {formatAmount(budgeted)}
                </span>
              </div>
              <div className="progress-track">
                <div className={fillClass} style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
        {(report?.budget_actuals ?? []).length === 0 && <p className="empty-state">No budget lines yet.</p>}
      </div>
    ),

    upcoming_bills: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Upcoming bills</span>
        </div>
        {upcoming.length > 0 ? (
          upcoming.map((r) => (
            <div
              className="suggested-row clickable-row"
              key={r.id}
              onClick={onOpenRecurring}
              title="Go to the Recurring tab"
            >
              <span className="row-icon-badge">
                <CategoryIcon category={r.category} iconKey={r.category ? categoryIconMap[r.category] : null} />
              </span>
              <div className="suggested-info">
                <div className="account-name-cell">{r.merchant}</div>
                <span className="account-col">{formatDisplayDate(r.next_date)}</span>
              </div>
              <span className="suggested-amt">{formatAmount(r.amount)}</span>
            </div>
          ))
        ) : (
          <p className="empty-state">Nothing due soon.</p>
        )}
      </div>
    ),

    recent_transactions: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Recent transactions</span>
          <button type="button" className="recent-see-all" onClick={onOpenTransactions}>See all</button>
        </div>
        <ul className="recent-transactions">
          {recent.map((t) => (
            <li key={t.id}>
              <button type="button" className="recent-transaction" onClick={onOpenTransactions} title="Go to the Transactions tab">
                <span className="row-icon-badge">
                  <CategoryIcon category={t.category} iconKey={t.category ? categoryIconMap[t.category] : null} />
                </span>
                <span className="recent-transaction-info">
                  <span>{t.description}</span>
                  <span className="recent-transaction-detail">{formatDisplayDate(t.date)} · {t.account_name}</span>
                </span>
                <span className={t.category ? "recent-transaction-category" : "recent-transaction-category needs-category"}>
                  {t.category || "Needs a category"}
                </span>
                <span className="amount-col">{formatAmount(t.amount)}</span>
              </button>
            </li>
          ))}
        </ul>
        {recent.length === 0 && <p className="empty-state">No transactions yet — import a CSV to get started.</p>}
      </div>
    ),

    goals_overview: (
      <div className="card dashboard-goals" data-savings-goals>
        <div className="card-head">
          <span className="reports-section-title">Savings goals</span>
          {buckets.length > 0 && (
            <button type="button" className="recent-see-all" onClick={onOpenBuckets}>
              All goals
            </button>
          )}
        </div>
        {buckets.length > 0 ? (
          <ul className="dashboard-goal-list">
            {buckets.map((b) => {
              const saved = parseFloat(b.saved_amount);
              const target = b.target_amount ? parseFloat(b.target_amount) : null;
              const pct = target && target > 0 ? Math.min(100, Math.max(0, (saved / target) * 100)) : null;
              return (
                <li key={b.id} className="dashboard-goal">
                  <span className="dashboard-goal-icon" style={b.color ? { color: "white", background: `linear-gradient(135deg, color-mix(in srgb, ${b.color} 65%, black), ${b.color})` } : undefined}>
                    <BucketIcon name={b.name} iconKey={b.icon_key} />
                  </span>
                  <div className="dashboard-goal-body">
                    <div className="dashboard-goal-line">
                      <b className="dashboard-goal-name">{b.name}</b>
                      <span className="account-col dashboard-goal-amount">
                        {target !== null ? `${wholeDollars(saved)} of ${wholeDollars(target)}` : wholeDollars(saved)}
                      </span>
                    </div>
                    {pct !== null && (
                      <div className="progress-track" aria-hidden="true">
                        <div className="progress-fill" style={{ width: `${pct}%`, background: b.color ?? undefined }} />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <>
            <p className="empty-state">No savings goals yet.</p>
            <button type="button" className="modal-secondary" onClick={onOpenBuckets}>
              Add a goal
            </button>
          </>
        )}
      </div>
    ),

    top_merchants: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Top merchants</span>
          {otherMerchantsMonth && <span className="account-col">{otherMerchantsMonth}</span>}
        </div>
        {topMerchantsList.length > 0 ? (
          topMerchantsList.map((m) => (
            <div key={m.description} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: 5 }}>
                <span style={{ fontWeight: 600 }}>{m.description}</span>
                <span className="amount-col">{formatAmount(m.amount)}</span>
              </div>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${(parseFloat(m.amount) / maxTopMerchant) * 100}%` }} />
              </div>
            </div>
          ))
        ) : (
          <p className="empty-state">{otherMerchantsMonth ? `No spending in ${otherMerchantsMonth}.` : "No spending yet this month."}</p>
        )}
        <div className="clickable-row" onClick={() => onOpenCashFlow("one-month")} title="Go to the Cash Flow tab" style={{ marginTop: 4 }}>
          <span className="category-link">View Cash Flow →</span>
        </div>
      </div>
    ),

    debt_payoff: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Debt payoff planner</span>
        </div>
        {payoffDebtAccounts.length > 0 ? (
          <>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Debt</th>
                  <th className="amount-col">Balance</th>
                </tr>
              </thead>
              <tbody>
                {payoffDebtAccounts.map((a) => (
                  <tr key={a.id}>
                    <td>{a.name}</td>
                    <td className="amount-col">{formatAmount(owedAmount(a))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="modal-message-secondary" style={{ marginTop: 8 }}>
              {formatAmount(totalOwed)} total across {payoffDebtAccounts.length} debt
              {payoffDebtAccounts.length === 1 ? "" : "s"}.
            </p>
          </>
        ) : (
          <p className="empty-state">No debt to pay off — nice.</p>
        )}
        <div className="clickable-row" onClick={() => onOpenCashFlow("debt")} title="Go to the Cash Flow tab" style={{ marginTop: 4 }}>
          <span className="category-link">Open payoff planner →</span>
        </div>
      </div>
    ),

    allocation: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Allocation</span>
        </div>
        {allocationData.length > 0 ? (
          <div className="donut-with-legend">
            <DonutChart data={allocationData} size={132} />
            <div>
              {allocationData.map((d) => (
                <div className="chart-legend-item" key={d.label} style={{ marginBottom: 8 }}>
                  <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                  {d.label}
                  <span className="account-col" style={{ marginLeft: "auto" }}>
                    {fmtMoneyShort(d.value)} ({allocationTotal ? ((d.value / allocationTotal) * 100).toFixed(0) : 0}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="empty-state">No holdings yet.</p>
        )}
        <div className="clickable-row" onClick={() => onOpenInvestments("mix")} title="Go to the Investments tab" style={{ marginTop: 4 }}>
          <span className="category-link">View Investments →</span>
        </div>
      </div>
    ),

    net_worth_by_member: (
      <div className="card">
        <div className="card-head">
          <span className="reports-section-title">Net worth by member</span>
        </div>
        {familyMembers.length > 0 ? (
          <table className="ledger">
            <thead>
              <tr>
                <th>Member</th>
                <th className="amount-col">Net Worth</th>
              </tr>
            </thead>
            <tbody>
              {netWorthByMemberRows.map((row) => (
                <tr key={row.name}>
                  <td className="member-name-cell">{row.name}</td>
                  <td className="amount-col">{formatAmount(row.amount)}</td>
                </tr>
              ))}
              {netWorthByMemberRows.length === 0 && (
                <tr>
                  <td colSpan={2} className="empty-state">
                    Nothing to show yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        ) : (
          <p className="empty-state">Add a family member from the Household tab to see this breakdown.</p>
        )}
        <div className="clickable-row" onClick={() => onOpenReports("people")} title="Go to the Reports tab" style={{ marginTop: 4 }}>
          <span className="category-link">View Reports →</span>
        </div>
      </div>
    ),
  };

  // Parameterized widgets (a specific account/bucket/investment account,
  // rather than one of the fixed catalog entries above) can't live in
  // `widgetContent`'s object literal — there's no bounded set of keys to
  // enumerate. Each returns `null` when its target has been deleted since
  // it was pinned; the pruning effect in App.tsx removes the dead entry
  // from the saved layout shortly after, so this is only ever a one-frame
  // gap rather than a permanently broken widget.
  function renderAccountWidget(targetId: number): React.ReactNode {
    const account = accounts.find((a) => a.id === targetId);
    if (!account) return null;
    return <AccountWidget account={account} onOpenAccounts={onOpenAccounts} />;
  }

  function renderBucketWidget(targetId: number): React.ReactNode {
    const bucket = buckets.find((b) => b.id === targetId);
    if (!bucket) return null;
    return <BucketWidget bucket={bucket} onOpenBuckets={onOpenBuckets} />;
  }

  function renderInvestmentWidget(accountName: string): React.ReactNode {
    const accountHoldings = holdings.filter((h) => h.account_name === accountName);
    if (accountHoldings.length === 0) return null;
    return <InvestmentWidget accountName={accountName} accountHoldings={accountHoldings} onOpenInvestments={() => onOpenInvestments()} />;
  }

  // VS-46. Which earlier months count towards a watch tile's usual month.
  const transactionHistory = useMemo(() => watchHistory(transactions), [transactions]);

  function renderWatchWidget(id: WidgetId, target: WatchTarget): React.ReactNode {
    const months = watchMonths(new Date());
    const missing =
      (target.kind === "category" && categories.length > 0 && !categories.includes(target.name)) ||
      (target.kind === "tag" && tags !== undefined && !tags.includes(target.name)) ||
      (target.kind === "filter" && savedFiltersLoaded && !savedFilters.some((f) => f.name === target.name));
    let totals = null;
    if (target.kind === "category") {
      totals = watchCategoryHistory ? categoryWatchTotals(target.name, spendingThisMonth, watchCategoryHistory) : null;
    } else {
      const values = watchFilterValues(target, savedFilters);
      // A saved filter that has not loaded yet shows nothing rather than a total of 0.
      if (!values) return missing ? <WatchWidget target={target} totals={null} usual={null} splitNote={false} missing onOpen={() => {}} onRemove={() => removeWidget(id)} /> : null;
      totals = watchTotals(transactions, values, months);
    }
    const splitNote =
      target.kind === "category" &&
      transactions.some((t) => t.split_count > 0 && t.date >= months.thisMonth.from && t.date <= months.thisMonth.to);
    return (
      <WatchWidget
        target={target}
        totals={totals}
        usual={totals ? usualMonth(totals.previous, months.previous, transactionHistory) : null}
        splitNote={splitNote}
        missing={missing}
        onOpen={() => onOpenWatch?.(target)}
        onRemove={() => removeWidget(id)}
      />
    );
  }

  function renderRegistryCard(cardId: FixedWidgetId, id: WidgetId): React.ReactNode {
    const module = CARD_REGISTRY[cardId];
    if (!module) return null;
    const ctx: CardContext = {
      accounts,
      assets,
      transactions,
      familyMembers,
      reportsPreset,
      reportSnapshot,
      reportSnapshotLoading,
      comparisons,
      reportSnapshotFailed,
      comparisonsFailed,
      formatAmount,
      onOpenReport,
    };
    return (
      <div className="card">
        {module.render(ctx, cardDetail(id, cardDetails ?? {}))}
        <OpenFullReport target={module.target(ctx)} onOpen={onOpenReport} />
      </div>
    );
  }

  function renderWidget(id: WidgetId): React.ReactNode {
    const parsed = parseWidgetId(id);
    if (parsed.kind === "fixed") return widgetContent[parsed.id] ?? renderRegistryCard(parsed.id, id);
    if (parsed.kind === "watch") return renderWatchWidget(id, { kind: parsed.watchKind, name: parsed.name });
    if (parsed.kind === "account") return renderAccountWidget(parsed.targetId);
    if (parsed.kind === "bucket") return renderBucketWidget(parsed.targetId);
    return renderInvestmentWidget(parsed.accountName);
  }

  // A pinned card is called by what it shows; every other card by its catalog name.
  const labelOf = useCallback(
    (id: WidgetId): string => {
      const parsed = parseWidgetId(id);
      if (parsed.kind === "account") return accounts.find((a) => a.id === parsed.targetId)?.name ?? widgetLabel(id);
      if (parsed.kind === "bucket") return buckets.find((b) => b.id === parsed.targetId)?.name ?? widgetLabel(id);
      if (parsed.kind === "investment") return parsed.accountName;
      if (parsed.kind === "watch") return parsed.name;
      return widgetLabel(id);
    },
    [accounts, buckets],
  );

  // Position and total count only what is on screen: Safe to spend stays in the saved layout while it is switched off.
  function announceMove(id: WidgetId, order: WidgetId[]) {
    const { position, total } = visiblePosition(order, id, isHiddenWidget);
    setLayoutAnnouncement(`Moved ${labelOf(id)} to position ${position} of ${total}.`);
    setLayoutAnnouncementCount((n) => n + 1);
  }

  // A widget that is in the layout but not shown (Safe to spend while it is turned off) must not count as a
  // neighbour: an arrow that swapped with it would change nothing on screen yet save a different order.
  const isHiddenWidget = useCallback((id: WidgetId) => id === "safe_to_spend" && !safeToSpendEnabled, [safeToSpendEnabled]);
  function neighbourIndex(index: number, dir: -1 | 1): number | null {
    for (let i = index + dir; i >= 0 && i < layoutWidgets.length; i += dir) {
      if (!isHiddenWidget(layoutWidgets[i])) return i;
    }
    return null;
  }

  // A card that moves in the grid (or into or out of the top Safe to spend row) can drop focus from the arrow that
  // was just pressed; put it back on that card's same arrow, or the other one when this one has nowhere left to go (DASH-5).
  const pendingArrowFocus = useRef<{ id: WidgetId; label: "Move up" | "Move down" } | null>(null);
  useLayoutEffect(() => {
    const pending = pendingArrowFocus.current;
    if (!pending) return;
    pendingArrowFocus.current = null;
    const card = Array.from(document.querySelectorAll<HTMLElement>("[data-widget-id]")).find((el) => el.dataset.widgetId === pending.id);
    const other = pending.label === "Move up" ? "Move down" : "Move up";
    for (const label of [pending.label, other]) {
      const arrow = card?.querySelector<HTMLButtonElement>(`.dashboard-widget-controls button[aria-label="${label}"]`);
      if (arrow && !arrow.disabled) {
        arrow.focus();
        return;
      }
    }
  });

  function moveWidget(index: number, dir: -1 | 1) {
    const next = moveByStep(layoutWidgets, layoutWidgets[index], dir, isHiddenWidget);
    if (next === layoutWidgets) return;
    pendingArrowFocus.current = { id: layoutWidgets[index], label: dir < 0 ? "Move up" : "Move down" };
    onSetLayoutWidgets(next);
    announceMove(layoutWidgets[index], next);
  }

  // Every finished move, from a drag or the narrow-window list, is saved once and spoken once.
  function commitMove(next: WidgetId[], movedId: WidgetId) {
    onSetLayoutWidgets(next);
    announceMove(movedId, next);
  }

  function removeWidget(id: WidgetId) {
    onSetLayoutWidgets(layoutWidgets.filter((w) => w !== id));
  }

  // The narrow list removes through the same path as the card's ✕, and says so, since no card disappears from view there.
  function removeWidgetFromList(id: WidgetId) {
    removeWidget(id);
    setLayoutAnnouncement(`Removed ${labelOf(id)}.`);
    setLayoutAnnouncementCount((n) => n + 1);
  }

  const presetKey = matchingLayoutPreset(layoutWidgets, cardWidths, customPresets, cardDetails);

  // The details go along with a size or detail change only when the caller keeps them, so a caller without any sees the two-argument call it always did.
  function saveArrangement(widgets: WidgetId[], widths: CardWidths, details: CardDetails | undefined) {
    if (details) onSetLayout(widgets, widths, details);
    else onSetLayout(widgets, widths);
  }

  // One card, with its drag handle and Customize controls. Its width only counts inside the grid, so the
  // card in the top row has no size menu.
  function renderCard(id: WidgetId, inGrid: boolean) {
    // The arrows work on the saved order, whatever order a held card has put on screen.
    const index = layoutWidgets.indexOf(id);
    const width = cardWidth(id, cardWidths);
    return (
      <SortableCard key={id} id={id}>
        {(card) => (
          <div
            ref={card.cardRef}
            data-widget-id={id}
            data-card-width={width}
            className={customizeMode ? "dashboard-widget-customizing" + dragClasses(card) : undefined}
          >
            {customizeMode && (
              <div className="dashboard-widget-controls">
                <button type="button" className="dashboard-widget-grip" title="Drag to move" {...card.gripProps}>⋮⋮</button>
                {inGrid && (
                  <span className="dashboard-widget-size">
                    <span aria-hidden="true">Size</span>
                    <MenuSelect
                      ariaLabel={`Size of ${labelOf(id)}`}
                      value={String(width)}
                      options={cardWidthRules(id).allowed.map((w) => ({ value: String(w), label: WIDTH_LABELS[w] }))}
                      onChange={(next) => saveArrangement(layoutWidgets, cardWidthsFor(layoutWidgets, { ...cardWidths, [id]: Number(next) as CardWidth }), cardDetails)}
                    />
                  </span>
                )}
                {CARDS_WITH_DETAIL.has(id as FixedWidgetId) && (
                  <span className="dashboard-widget-size" data-card-detail>
                    <span aria-hidden="true">Detail</span>
                    <MenuSelect
                      ariaLabel={`Detail of ${labelOf(id)}`}
                      value={cardDetail(id, cardDetails ?? {})}
                      options={(Object.keys(DETAIL_LABELS) as CardDetail[]).map((d) => ({ value: d, label: DETAIL_LABELS[d] }))}
                      onChange={(next) => saveArrangement(layoutWidgets, cardWidths, cardDetailsFor(layoutWidgets, { ...cardDetails, [id]: next as CardDetail }))}
                    />
                  </span>
                )}
                <button
                  type="button"
                  className="modal-secondary"
                  onClick={() => moveWidget(index, -1)}
                  disabled={neighbourIndex(index, -1) === null}
                  aria-label="Move up"
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="modal-secondary"
                  onClick={() => moveWidget(index, 1)}
                  disabled={neighbourIndex(index, 1) === null}
                  aria-label="Move down"
                >
                  ↓
                </button>
                <button type="button" className="modal-secondary" onClick={() => removeWidget(id)} aria-label="Remove widget">
                  ✕
                </button>
              </div>
            )}
            {renderWidget(id)}
          </div>
        )}
      </SortableCard>
    );
  }

  // The grid's children: every card in order and, after each run of tiles, the hidden-accounts note and the
  // detail panel of whichever tile in that run is open. Built from the saved order, or from the live order
  // while a card is held (the sortable hands it to us).
  function gridItems(order: WidgetId[]): React.ReactNode[] {
    const ids = order.filter((id) => !isHiddenWidget(id));
    const items: React.ReactNode[] = [];
    let run: WidgetId[] = [];
    ids.forEach((id, i) => {
      items.push(renderCard(id, true));
      if (!isCompactWidget(id)) return;
      run.push(id);
      if (i + 1 < ids.length && isCompactWidget(ids[i + 1])) return;
      if (hiddenCount > 0) {
        items.push(
          <p key={`note:${run[0]}`} className="field-hint hidden-accounts-note">
            Includes {hiddenCount} hidden account{hiddenCount === 1 ? "" : "s"}.
          </p>,
        );
      }
      items.push(
        <StatDetailPanel
          key={`detail:${run[0]}`}
          isOpen={expandedStat !== null && run.some((w) => STAT_KEY_BY_WIDGET[w] === expandedStat)}
          title={expandedStat ? STAT_LABELS[expandedStat] : null}
          rows={expandedStat ? breakdowns[expandedStat] : null}
          changeRows={expandedStat ? changeBreakdowns[expandedStat] : null}
          changeLabel={monthsSpan > 1 ? `over ${monthsSpan}mo` : undefined}
          changeGoodDirection={expandedStat ? changeGoodDirection[expandedStat] : "up"}
          emptyMessage="No accounts contribute to this yet."
          onClose={() => setExpandedStat(null)}
        />,
      );
      run = [];
    });
    return items;
  }

  // Safe to spend sits beside Ask the Vault in one top row when it is on, has something to show, and is first
  // in the layout (VS-149, owner decision following the demo). In every other case Ask the Vault stays the
  // full card under the title.
  // While a card is held the order drawn is the live one, so the hero slot follows the held card in and out (D-013).
  const listRef = useRef<HTMLDivElement>(null);
  const packedGridRef = usePackedGrid();
  const heroAvailable = safeToSpendEnabled && safeToSpendForecast !== null;
  const askDraft = useAskVaultDraft();
  const askCard = (
    <AskVaultCard
      draft={askDraft}
      ready={preparedAskMerchants === askMerchants}
      getContext={getAskContext}
      legacyAsk={legacyAsk}
      dataKey={askDataKey}
      reloadKey={transactions}
      accountNames={accountNames}
      onOpenTransactions={onOpenLedgerFiltered}
      onOpenAccounts={onOpenAccounts}
    />
  );

  return (
    <div className="reports-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title">Dashboard</h1>
            {onOpenHelp && <HelpLink tab="dashboard" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">Your accounts, budget, and goals at a glance.</p>
        </div>
        <div className="page-actions">
          <button type="button" onClick={onAddTransaction}>
            + Add transaction
          </button>
          <button type="button" className="modal-secondary" onClick={onAddAccount}>
            + Add account
          </button>
          <button type="button" className="modal-secondary" onClick={onOpenBudget}>
            Set budget
          </button>
          <button type="button" className="modal-secondary" onClick={onOpenBuckets}>
            Update goals
          </button>
        </div>
      </div>
      {!customizeMode && <FirstRunChecklist steps={checklistSteps} noAccounts={accounts.length === 0} />}
      {/* After setup, Ask the Vault stays this big card, directly under the title row; don't shrink
          it into the title row. DashboardView.test.tsx and feature270 pin this. The one exception (VS-149, the
          owner's later decision to follow the demo): Safe to spend on and first puts the two side by side below. */}
      {/* Only the grip on a card drags it. The sortable saves once, when a card is dropped; onCommit is the one place
          a drag reaches onSetLayoutWidgets, and it speaks through the same live region as the arrows (so the
          sortable's own spoken message is not used). The Ask the Vault card and the toolbar are drawn inside it
          because where Ask the Vault sits depends on the order drawn, but they are not part of the list of cards
          (a card let go over them is let go outside the list). */}
      <DashboardSortable
        order={layoutWidgets}
        disabled={!customizeMode || showReorderList}
        isHidden={isHiddenWidget}
        labelOf={labelOf}
        listRef={listRef}
        onCommit={commitMove}
      >
      {(drawnOrder) => {
      const heroSafe = !showReorderList && heroAvailable && drawnOrder[0] === "safe_to_spend";
      return (<>
      {!heroSafe && askCard}

      <DashboardLayoutToolbar
        onSetLayout={onSetLayout}
        onOpenAddWidget={onOpenAddWidget}
        presetKey={presetKey}
        layout={layout}
      />

      <div className="dashboard-card-rows" ref={listRef}>
      {heroSafe && (
        <div className="dashboard-hero-row">
          {renderCard("safe_to_spend", false)}
          {askCard}
        </div>
      )}

      {customizeMode && (
        <p className="sr-only" role="status" data-layout-announcer>
          <span key={layoutAnnouncementCount}>{layoutAnnouncement}</span>
        </p>
      )}

      {showReorderList && <ReorderList order={layoutWidgets} isHidden={isHiddenWidget} labelOf={labelOf} onCommit={commitMove} onRemove={removeWidgetFromList} />}

      {!showReorderList && layoutWidgets.length > 0 && (
        <div className="dashboard-grid" ref={packedGridRef}>{gridItems(heroSafe ? drawnOrder.filter((id) => id !== "safe_to_spend") : drawnOrder)}</div>
      )}
      </div>
      {layoutWidgets.length === 0 && (
        <p className="empty-state" role="status" data-empty-dashboard>
          Your Dashboard has no cards. Open the Layout menu and choose Customize, then + Add widget, or choose Default.
        </p>
      )}
      </>);
      }}
      </DashboardSortable>
    </div>
  );
}
