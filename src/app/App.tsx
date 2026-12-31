import { useProfileActions } from "../features/profiles/useProfileActions";
import { isPhone } from "../shared/lib/isPhone";
import { usePhoneCopy } from "../shared/lib/usePhoneCopy";
import { notifyDataWrite } from "../askVault/common/dataWriteEvents";
import { listen } from "@tauri-apps/api/event";
import { ViewOnlyNotice } from "../mobile/ViewOnlyNotice";
import { AutoSync, clearResumeTab, takeResumeTab } from "../mobile/AutoSync";
import { useAccountActions } from "../features/transactions/useAccountActions";
import { useFamilyMemberActions } from "../features/household/useFamilyMemberActions";
import { useCategoryActions } from "../features/transactions/useCategoryActions";
import { useFeatureToggleActions } from "../features/settings/useFeatureToggleActions";
import { useSetupImportActions } from "../features/imports/useSetupImportActions";
import { useBackupActions } from "../features/backups/useBackupActions";
import { useRecurringActions } from "../features/budgets/useRecurringActions";
import { useGoalActions } from "../features/budgets/useGoalActions";
import { useBudgetActions } from "../features/budgets/useBudgetActions";
import { useInvestmentActions } from "../features/investments/useInvestmentActions";
import { contributionMessage, maintenanceNotes } from "../shared/lib/maintenanceMessages";
import { observeRead, publishRead } from "../shared/native/observeRead";
import { useFinancialRead } from "../shared/hooks/useFinancialRead";
import type { DashboardSnapshot, ReportSummarySnapshot } from "../shared/native/financialContracts";
import { FinancialReadState } from "../shared/native/FinancialReadState";
import type { BudgetSnapshot, ReportSnapshot } from "../shared/native/financialContracts";
import { comparisonsFromResponse } from "./comparisonsState";
import type { CashFlowCardsData, InvestmentCardsData } from "../features/dashboard/cards/types";
import { useMoneyPutIn } from "./investmentCardsData";
import { useHouseholdMonth } from "./householdCardsData";
import { debtPlanArgs, debtPlanKey, useKeyedRead, valueFor } from "./cashFlowCardsData";
import { cashFlowNeeds, comparisonsNeeded, investmentFocusAccount, recurringInitialView, reportsInitialPreset, resetsBudgetMonth, snapshotNeeded, startTabsFor, tabForPage, type DashboardReturn, type PageStartTab } from "./dashboardReturn";
import { BackToDashboardBar } from "../features/reports/BackToDashboardBar";
import { getComparisons, getComparisonSetup, useGeneration } from "../features/comparisons/api";
import type { ComparisonsReport } from "../features/comparisons/types";
import { presetRange, type RangePreset } from "../shared/lib/reportRange";
import { PasswordNudge } from "../features/profiles/PasswordNudge";
import { captureManualLockGeneration, useManualProfileLock } from "../features/profiles/useManualProfileLock";
// Eager stylesheet modules keep the original cascade and prevent lazy views from reloading base rules.
import "../shared/ui/App.css";
import "./AppShell.css";
import "../shared/ui/SharedButtons.css";
import "../shared/ui/SharedCards.css";
import "../features/transactions/AccountsCards.css";
import "../features/budgets/BudgetAndGoals.css";
import "../features/dashboard/DashboardCards.css";
import "../features/transactions/Transactions.css";
import "../features/transactions/Rules.css";
import "../features/dashboard/FirstRunChecklist.css";
import "../shared/ui/Modal.css";
import "./AppResponsive.css";
import "../features/reports/CashFlowCharts.css";
import "../features/investments/AccumulationSection.css";
import "./LaunchErrorScreen.css";
import "../features/profiles/ProfileAccess.css";
import "../features/profiles/ProtectionSetupDialog.css";
import "../shared/ui/SharedControls.css";
import "../features/transactions/AppliedPaymentDetails.css";
import "../features/help/LegalNotice.css";
import "../shared/ui/MenuSelect.css";
import "../themes/retro.css";
import "../themes/futuristic.css";
import { TransactionSavedFilters } from "../features/transactions/TransactionSavedFilters";
import { useTransactionList } from "../features/transactions/useTransactionList";
import { recordTransactionPerf } from "../features/transactions/transactionPerf";
import { TransactionReadState } from "../features/transactions/TransactionReadState";
import { useTransactionData } from "../features/transactions/useTransactionData";
import { useTransactionTransfers } from "../features/transactions/useTransactionTransfers";
import { useTransactionBulkActions } from "../features/transactions/useTransactionBulkActions";
import { useTransactionRowActions } from "../features/transactions/useTransactionRowActions";
import { useTransactionMove } from "../features/transactions/useTransactionMove";
import { MoveTransactionsDialog } from "../features/transactions/MoveTransactionsDialog";
import { TransactionMoveHistory } from "../features/transactions/TransactionMoveHistory";
import { TransactionsTable } from "../features/transactions/TransactionsTable";
import { TransactionsNeedsCategory } from "../features/transactions/TransactionsNeedsCategory";
import { SidebarControls } from "../shared/ui/SidebarControls";
import { useResolvedTheme } from "../shared/hooks/useResolvedTheme";
import { HelpLink } from "../shared/ui/HelpLink";
import { TransactionsPageActions } from "../features/transactions/TransactionsPageActions";
import { TransactionsReviewMenu } from "../features/transactions/TransactionsReviewMenu";
import { TransactionBulkActionsBar } from "../features/transactions/TransactionBulkActionsBar";
import { TransactionFilterBar } from "../features/transactions/TransactionFilterBar";
import { SetupImportReviewDialog } from "../features/imports/SetupImportReviewDialog";
import { RecategorizedReviewPanel } from "../features/transactions/RecategorizedReviewPanel";
import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { accountTypeLabel, pickDefaultAccountId } from "../shared/lib/accountGroups";
import { useApplicationCalls } from "../shared/hooks/useApplicationCalls";
import { bannerErrors } from "../shared/native/applicationContracts";
import { getVersion } from "@tauri-apps/api/app";
import { open, save } from "../shared/native/nativeDialog";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import vaultSpendIcon from "../assets/vault-spend-icon-1024.png";
import { createTransactionExporter } from "../features/transactions/transactionExport";
import { createReportPdfSaver } from "../features/reports/reportPdfSave";
import { toCsv } from "../features/imports/csv";
import { CHANGELOG } from "../shared/lib/changelog";
import {
  THEME_STORAGE_KEY,
  THEME_STYLE_STORAGE_KEY,
  applyAppearancePrefs,
  readStoredAppearancePrefs,
  readThemeStyle,
  saveAppearancePrefs,
  type AppearancePrefs,
} from "../shared/lib/themeBootstrap";
import { ModalShell } from "../shared/ui/Modal";
import { AddWidgetDialog } from "../features/dashboard/AddWidgetDialog";
import { CategoryTransactionsDialog } from "../features/transactions/CategoryTransactionsDialog";
import { ChooseImportAccountDialog } from "../features/imports/ChooseImportAccountDialog";
import { ConfirmInvertDialog } from "../features/imports/ConfirmInvertDialog";
import { CsvExportWarningDialog } from "../features/transactions/CsvExportWarningDialog";
import { ManageCategoriesDialog } from "../features/transactions/ManageCategoriesDialog";
import { ManageFamilyMembersDialog } from "../features/household/ManageFamilyMembersDialog";
import { MonthExpenseDetailDialog } from "../features/reports/MonthExpenseDetailDialog";
import { NewAccountDialog } from "../features/transactions/NewAccountDialog";
import { NewCategoryDialog } from "../features/transactions/NewCategoryDialog";
import { NewTransactionDialog } from "../features/transactions/NewTransactionDialog";
import { TransferReviewDialog } from "../features/transactions/TransferReviewDialog";
import { AutoLinkedReviewDialog } from "../features/transactions/AutoLinkedReviewDialog";
import { ChooseExistingDataSourceDialog } from "../features/profiles/ChooseExistingDataSourceDialog";
import { SwitchToProtectedProfileDialog } from "../features/profiles/SwitchToProtectedProfileDialog";
import { UseExistingDataFileDialog } from "../features/profiles/UseExistingDataFileDialog";
import { WELCOME_SEEN_STORAGE_KEY, WelcomeDialog } from "./WelcomeDialog";
import { WhatsNewDialog } from "./WhatsNewDialog";
import { TransactionNotesDialog } from "../features/transactions/TransactionNotesDialog";
import { ReceiptsDialog } from "../features/receipts/ReceiptsDialog";
import { useReceiptIds } from "../features/receipts/useReceiptIds";
import { ColumnMappingDialog } from "../features/imports/ColumnMappingDialog";
import { sampleAmounts, needsMapping, type ColumnInspection, type ColumnMap, type ColumnMapSource } from "../shared/lib/columnMapping";
import { importSignSuggestion, type ImportSignCounts, type ImportSignSuggestion } from "../shared/lib/importSigns";
import {
  DEFAULT_LAYOUT,
  cardDetailsFor,
  cardWidthsFor,
  openDashboard,
  parseWidgetId,
  renameCategoryWatch,
  renameCategoryWatchInPresets,
  renameCategoryWatchWidths,
  saveDashboard,
  type CardDetails,
  type CardWidths,
  type WidgetId,
} from "../shared/lib/dashboardLayout";
import { watchLedgerFilter, watchMonths } from "../features/dashboard/watchlist";
import { idleAccountDays } from "../features/dashboard/needsAttention";
import { ProfileSwitcher } from "../features/profiles/ProfileSwitcher";
import { MobilePairingPrompt } from "../mobile/MobilePairingPrompt";
import { lockCurrentProfile, logOut, unlockProfile } from "../shared/lib/protection";
import { hasObservableUnsavedInput } from "../shared/lib/unsavedInput";

import { paymentDisplayIndex } from "../features/transactions/paymentDiscovery";
import { usePaymentSource } from "../features/transactions/usePaymentSource";

import { MonthReviewDialog } from "../features/transactions/MonthReviewDialog";
import { AccountDetailView } from "../features/transactions/AccountDetailView";

import { ImportReviewDialog } from "../features/imports/ImportReviewDialog";
import { useImportReview } from "../features/imports/useImportReview";
import { useFolderImports } from "../features/folderImports/useFolderImports";
import { FolderActivityDialog } from "../features/folderImports/FolderActivityDialog";
import { FolderImportsSettings } from "../features/folderImports/FolderImportsSettings";
import type { FolderBatch } from "../features/folderImports/folderImportsApi";
import { LEDGER_STEPS, transactionsShownLabel, rowsToShowFor, showMoreLabel } from "../features/transactions/transactionPaging";
import { SELECT_ALL_CAP } from "../features/transactions/transactionSelection";

import { ImportInboxDialog } from "../features/imports/ImportInboxDialog";
import { CommandPalette, ShortcutsDialog } from "./CommandPalette";
import type { PaletteEntry } from "./paletteSearch";
import { buildInbox, inboxButtonLabel, withoutUncategorizedOnly, type InboxItem } from "../features/imports/importInbox";
import { monthReviewDue } from "../features/transactions/monthReview";
import { loadPrivacyPrefs, savePrivacyPrefs, startPrivacyMask, type PrivacyPrefs } from "../shared/lib/privacy";
// Each tab view is its own chunk, loaded only the first time its tab is
// actually opened, instead of every tab's code shipping in the one
// startup bundle regardless of whether the user ever visits it.
// Each view's code is fetched once and ahead of time (see viewLoaders.ts), so opening a view never
// waits behind React's hold-back of freshly loaded lazy content.
const viewLoaders = createViewLoaders<unknown, string>({
  accounts: () => import("../features/transactions/AccountsView").then((m) => ({ default: m.AccountsView })),
  recurring: () => import("../features/budgets/RecurringView").then((m) => ({ default: m.RecurringView })),
  buckets: () => import("../features/budgets/BucketsView").then((m) => ({ default: m.BucketsView })),
  budget: () => import("../features/budgets/BudgetView").then((m) => ({ default: m.BudgetView })),
  reports: () => import("../features/reports/ReportsView").then((m) => ({ default: m.ReportsView })),
  settings: () => import("../features/settings/SettingsView").then((m) => ({ default: m.SettingsView })),
  investments: () => import("../features/investments/InvestmentsView").then((m) => ({ default: m.InvestmentsView })),
  household: () => import("../features/household/HouseholdView").then((m) => ({ default: m.HouseholdView })),
  cashflow: () => import("../features/reports/CashFlowView").then((m) => ({ default: m.CashFlowView })),
  dashboard: () => import("../features/dashboard/DashboardView").then((m) => ({ default: m.DashboardView })),
  help: () => import("../HelpView").then((m) => ({ default: m.HelpView })),
});
// Once a view's code has arrived it is drawn directly; React.lazy would suspend on every first draw,
// even for code already in memory, and then hold the content back for about 300 ms.
function lazyView<C extends ComponentType<any>>(name: string) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const Lazy = lazy(() => viewLoaders.load(name) as Promise<{ default: C }>);
  return function View(props: ComponentProps<C>) {
    const ready = viewLoaders.peek(name) as { default: C } | undefined;
    return ready ? createElement(ready.default, props) : createElement(Lazy, props as ComponentProps<typeof Lazy>);
  };
}
const AccountsView = lazyView<typeof import("../features/transactions/AccountsView").AccountsView>("accounts");
const RecurringView = lazyView<typeof import("../features/budgets/RecurringView").RecurringView>("recurring");
const BucketsView = lazyView<typeof import("../features/budgets/BucketsView").BucketsView>("buckets");
const BudgetView = lazyView<typeof import("../features/budgets/BudgetView").BudgetView>("budget");
const ReportsView = lazyView<typeof import("../features/reports/ReportsView").ReportsView>("reports");
const SettingsView = lazyView<typeof import("../features/settings/SettingsView").SettingsView>("settings");
const InvestmentsView = lazyView<typeof import("../features/investments/InvestmentsView").InvestmentsView>("investments");
const HouseholdView = lazyView<typeof import("../features/household/HouseholdView").HouseholdView>("household");
const CashFlowView = lazyView<typeof import("../features/reports/CashFlowView").CashFlowView>("cashflow");
const DashboardView = lazyView<typeof import("../features/dashboard/DashboardView").DashboardView>("dashboard");
const HelpView = lazyView<typeof import("../HelpView").HelpView>("help");

import { UpdateBanner } from "../features/updates/UpdateBanner";
import { SidebarNav } from "./SidebarNav";
import { useSidebarOverlay } from "./useSidebarOverlay";
import { sidebarToggleName } from "./phoneLayout";
import { formatAmount, formatDisplayDate, toLocalIsoDate } from "../shared/lib/format";
import { useDelayedVisibility } from "../shared/hooks/useDelayedVisibility";
import { DataLoading } from "./DataLoading";

import { invokeProfile } from "../shared/native/profileIpc";
import { createViewLoaders } from "./viewLoaders";
import { createElement, type ComponentProps, type ComponentType } from "react";
import { ensureUiStateMigrated, getCurrentGeneration, getProfileUiState, setProfileUiState } from "../shared/lib/profileUiState";
import { savedTopMerchantsMonth, topMerchantsMonthFor, useReportSelections, type ReportSelections } from "../shared/lib/reportSelections";
import { forecastDaysFor } from "../features/reports/forecastChart";
import type {
  Account,
  AllocationTarget,
  AnomalyFlag,
  BackgroundSettings,
  AppSettings,
  Asset,
  Backup,
  Bucket,
  CashFlow,
  MonthReview,
  CategoryAmount,
  CategoryIconEntry,
  CategoryTransaction,
  DebtPayoffPlan,
  FamilyMember,
  BillAwareForecast,
  Holding,
  LivePriceSettings,
  MonthExpenseDetail,
  Profile,
  PortfolioPoint,
  Recurring,
  RecurringCandidate,
  RecurringMatch,
  RecurringTotals,
  MaintenanceSummary,
  SetupImportPreview,
  SinkingFundContribution,
  ThemeStyle,
  Transaction,
  YoyCashFlow,
} from "../shared/lib/types";
import { MenuSelect } from "../shared/ui/MenuSelect";
import { errorMessage, errorMessageWithDetail, withRecovery } from "../shared/lib/errorMessage";
import { sumMoney } from "../shared/lib/money";
import { holdingCount } from "../features/investments/holdingImport";
import { StatusBanner } from "./StatusBanner";
import { statusLifetimeMs } from "./statusLifetime";
import { shouldShowMemberColumn, transactionColumnCount as computeTransactionColumnCount } from "../features/transactions/transactionHelpers";
import {
  NAV_ORDER_STORAGE_KEY,
  getLastUsedAccountId,
  loadTransactionDensity,
  loadNavOrder,
  type TransactionDensity,
} from "../shared/native/appStorage";
import {
  NAV_ITEMS,
  PINNED_NAV_ITEMS,
  UNCATEGORIZED_FILTER,
  type TransactionSortColumn,
  type NewAccountResult,
  type PendingDialog,
  type StatusKind,
  type Tab,
  type Theme,
} from "../shared/native/appTypes";
import type { SettingsGroupId } from "../shared/lib/settingsIndex";
import { drillLedgerFilter, drillStillShown, type ReportDrill } from "../features/reports/reportReturn";
import { ReportReturnBar } from "../features/reports/ReportReturnBar";

const EMPTY_TRANSACTIONS: Transaction[] = [];
const EMPTY_FLAGS: AnomalyFlag[] = [];
const EMPTY_ACCOUNTS: Account[] = [];
const EMPTY_MEMBERS: FamilyMember[] = [];
const EMPTY_STRINGS: string[] = [];
const NO_CATEGORY_SPENDING: CategoryAmount[] = [];
const EMPTY_ICONS: CategoryIconEntry[] = [];

function App({
  initialStatus,
  initialTab,
  afterSync,
  onDataFileChanged,
}: {
  initialStatus: string;
  initialTab: Tab;
  /** The page restarted to show a new copy from the computer. */
  afterSync: boolean;
  /** Called after `relocate_data_file`/`restore_backup` succeeds — the Rust
   * side has already hot-swapped its live connection to the new file (see
   * commands.rs), so all this needs to do is force every piece of frontend
   * state to re-fetch from scratch. The wrapper below does that by
   * remounting this whole component under a fresh `key`, carrying `message`
   * over as the freshly-mounted instance's starting status banner. */
  onDataFileChanged: (message: string, tab?: Tab) => void;
}) {
  const [activeTab, setActiveTab] = useState<Tab>(initialTab);
  /** The tab a Dashboard link asks a page to open on (VS-31). Forgotten as soon as that page is left, so the
   * sidebar always opens a page on its first tab. */
  const [pageStartTab, setPageStartTab] = useState<PageStartTab>({});
  /** Set when a Dashboard card's "Open full report" link opened a page (VS-118): shows the way back, and the range the card was drawn for. */
  const [dashboardReturn, setDashboardReturn] = useState<DashboardReturn>(null);
  const [dashboardPreset, setDashboardPreset] = useState<RangePreset | undefined>(undefined);
  useEffect(() => {
    if (dashboardReturn && activeTab !== tabForPage(dashboardReturn.page)) {
      setDashboardReturn(null);
      setDashboardPreset(undefined);
    }
  }, [activeTab, dashboardReturn]);
  useEffect(() => {
    setPageStartTab((cur) => {
      const keep: typeof cur = {};
      if (activeTab === "cashflow" && cur.cashflow) keep.cashflow = cur.cashflow;
      if (activeTab === "reports" && cur.reports) keep.reports = cur.reports;
      if (activeTab === "investments" && cur.investments) keep.investments = cur.investments;
      if (activeTab === "recurring" && cur.recurring) keep.recurring = cur.recurring;
      return Object.keys(cur).every((k) => k in keep) ? cur : keep;
    });
  }, [activeTab]);
  /** Opens Transactions on one category, some accounts and a date range. Replaces the ledger's live filters; saved filters are untouched. */
  const openLedgerFiltered = ({ category, accountIds, from, to }: { category: string; accountIds: number[]; from: string; to: string }) => {
    setSearchText("");
    setFilterCategory(category);
    setFilterAccountIds(accountIds.length > 0 ? new Set(accountIds) : "all");
    setFilterMemberIds("all");
    setFilterFrom(from);
    setFilterTo(to);
    setFilterTag("all");
    setOnlyWithReceipts(false);
    setSelectedIds(new Set());
    setActiveTab("ledger");
  };
  /** The Reports row the ledger was opened from (VS-98), for the way back. Session-only: App unmounts on lock, profile switch and data-file change. */
  const [reportDrill, setReportDrill] = useState<ReportDrill | null>(null);
  /** Set by "Back to Reports" so Reports opens on the tab, range and row it was left on; cleared once Reports is left. */
  const [reportRestore, setReportRestore] = useState<ReportDrill | null>(null);
  useEffect(() => {
    if (activeTab !== "ledger") setReportDrill(null);
    if (activeTab !== "reports") setReportRestore(null);
  }, [activeTab]);
  /** Asks Settings to open a group; "manage profiles" in the sidebar uses it. A new nonce asks again. */
  const [settingsJump, setSettingsJump] = useState<{ group: SettingsGroupId; nonce: number } | undefined>(undefined);
  // The page whose ? button opened Help: Help opens that page's section. Cleared once Help is left,
  // so opening Help from the sidebar later starts with every section closed.
  const [helpFocus, setHelpFocus] = useState<Tab | null>(null);
  function openHelpFor(tab: Tab) {
    setHelpFocus(tab);
    setActiveTab("help");
  }
  useEffect(() => {
    if (activeTab !== "help") setHelpFocus(null);
  }, [activeTab]);
  const mainScrollRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [activeTab]);
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      return (localStorage.getItem(THEME_STORAGE_KEY) as Theme | null) ?? "system";
    } catch {
      return "system";
    }
  });
  const [themeStyle, setThemeStyleState] = useState<ThemeStyle>(() => {
    try {
      return readThemeStyle(localStorage.getItem(THEME_STYLE_STORAGE_KEY));
    } catch {
      return readThemeStyle(null);
    }
  });
  const [appearance, setAppearance] = useState<AppearancePrefs>(readStoredAppearancePrefs);
  const [navOrder, setNavOrder] = useState<Tab[]>(loadNavOrder);
  const [dragNavTab, setDragNavTab] = useState<Tab | null>(null);
  // Below 1000px the sidebar shows icons only; "Show names" lays the full sidebar over the page
  // (see useSidebarOverlay for what closes it).
  const sidebarRef = useRef<HTMLElement>(null);
  const {
    expanded: sidebarExpanded,
    setExpanded: setSidebarExpanded,
    iconOnly: sidebarIconOnly,
    handleBlur: handleSidebarBlur,
  } = useSidebarOverlay(sidebarRef);
  const [dashboardArrangement, setDashboardArrangement] = useState<{ widgets: WidgetId[]; widths: CardWidths; details: CardDetails }>({ widgets: DEFAULT_LAYOUT, widths: {}, details: {} });
  const { widgets: layoutWidgets, widths: cardWidths, details: cardDetails } = dashboardArrangement;
  // Set once the person changes the layout, so a slow first read of the saved one (it arrives
  // asynchronously after mount) can't land afterwards and undo what they just did.
  const layoutEditedRef = useRef(false);
  const [addWidgetModalOpen, setAddWidgetModalOpen] = useState(false);
  useLayoutEffect(() => { recordTransactionPerf("app-commit"); });
  const transactionData = useTransactionData();
  const { refresh, call: rawTransactionCall, revision: transactionRevision } = transactionData;
  const applicationCalls = useApplicationCalls(rawTransactionCall);
  const invoke = applicationCalls.call;
  const callTransaction = invoke;
  const financialRevision = applicationCalls.revision;
  const dependentRevision = transactionRevision + ":" + financialRevision;
  const transactions = transactionData.snapshot?.transactions ?? EMPTY_TRANSACTIONS;
  const anomalyFlags = transactionData.snapshot?.flags ?? EMPTY_FLAGS;
  const accounts = transactionData.snapshot?.accounts ?? EMPTY_ACCOUNTS;
  const familyMembers = transactionData.snapshot?.members ?? EMPTY_MEMBERS;
  const allTags = transactionData.snapshot?.tags ?? EMPTY_STRINGS;
  const usedCategories = transactionData.snapshot?.categories ?? EMPTY_STRINGS;
  const categoryIcons = transactionData.snapshot?.categoryIcons ?? EMPTY_ICONS;
  const stats = transactionData.snapshot?.stats ?? null;
  const dataLoaded = transactionData.snapshot !== null;
  const [reportSelections, changeReportSelections, savedChoices] = useReportSelections(accounts, dataLoaded);
  const setReportSelection = (change: Partial<ReportSelections>) => changeReportSelections((s) => ({ ...s, ...change }));
  const {
    editingAmount,
    editingDate,
    editingDescription,
    confirmingDeleteId,
    applyingDebtId,
    applyDebtForm,
    editingPrincipalId,
    principalDraft,
    expandedSplitId,
    splitLines,
    newTagText,
    taggingId,
    notesDialogFor,
    setEditingAmount,
    setEditingDate,
    setEditingDescription,
    setConfirmingDeleteId,
    setApplyingDebtId,
    setApplyDebtForm,
    setEditingPrincipalId,
    setPrincipalDraft,
    setExpandedSplitId,
    setNewTagText,
    setTaggingId,
    setNotesDialogFor,
    commitAmountEdit,
    commitDateEdit,
    commitDescriptionEdit,
    handleMemberChangeForTransaction,
    handleSetExcludedFromBudget,
    handleDeleteTransaction,
    startApplyingDebtPayment,
    handleApplyDebtPayment,
    handleUnapplyDebtPayment,
    startEditingPrincipal,
    handleSetPrincipalAmount,
    handleResetPrincipalAmount,
    toggleSplitEditor,
    addSplitLine,
    removeSplitLine,
    updateSplitLine,
    splitRemaining,
    saveSplits,
    clearSplits,
    handleSaveNotes,
    handleAddTag,
    handleRemoveTag,
  } = useTransactionRowActions({ data: transactionData, accounts, categories: usedCategories, onStatus: setStatus });
  const [pendingPaymentId, setPendingPaymentId] = useState<number | null>(null);
  const receipts = useReceiptIds(transactions);
  const {
    searchText,
    setSearchText,
    filterCategory,
    setFilterCategory,
    filterAccountIds,
    setFilterAccountIds,
    filterMemberIds,
    setFilterMemberIds,
    filterFrom,
    setFilterFrom,
    filterTo,
    setFilterTo,
    filterTag,
    setFilterTag,
    onlyWithReceipts,
    setOnlyWithReceipts,
    savedFilters,
    savedFiltersLoaded,
    savingFilter,
    setSavingFilter,
    newFilterName,
    setNewFilterName,
    saveCurrentFilter,
    applySavedFilter,
    deleteSavedFilter,
    sortColumn,
    setSortColumn,
    sortDirection,
    setSortDirection,
    pageSize,
    setPageSize,
    shownCount,
    setShownCount,
    selectAllBatch,
    selectAllMessage,
    moveSelectionOffer,
    selectAllMatchingForMove,
    selectedIds,
    setSelectedIds,
    filteredTransactions,
    sortedTransactions,
    displayTransactions,
    inLegByOutId,
    pagedTransactions,
    shownTransactions,
    selectedPairForLink,
    selectedAccountNames,
    toggleSort,
    toggleSelectedMany,
    toggleSelected,
    toggleSelectAll,
  } = useTransactionList({
    transactions,
    receiptIds: receipts.ids,
    active: activeTab === "ledger",
    pendingPaymentId,
    onSelectionLimit: () => setStatus(`A change can apply to at most ${SELECT_ALL_CAP} transactions at a time.`, "info"),
  });
  const [highlightedPaymentRow, setHighlightedPaymentRow] = useState<number | null>(null);
  const [receiptsFor, setReceiptsFor] = useState<Transaction | null>(null);
  const loadPaymentSource = usePaymentSource((source) => {
    setSearchText("");
    setFilterCategory("all");
    setFilterAccountIds("all");
    setFilterMemberIds("all");
    setFilterFrom("");
    setFilterTo("");
    setFilterTag("all");
    setOnlyWithReceipts(false);
    setSelectedIds(new Set());
    setPendingPaymentId(source.id);
    setActiveTab("ledger");
    setStatus(`Opened payment from ${source.account_name}.`, "info");
  }, message => setStatus(message, "info"), async () => (await refresh()).transactions);

  function openPayment(sourceId: number) {
    setPendingPaymentId(null);
    setHighlightedPaymentRow(null);
    void loadPaymentSource(sourceId);
  }

  /** The load of the saved arrangement; its saves use the same profile generation, and none follow a failed read. */
  const savedDashboard = useRef<ReturnType<typeof openDashboard> | null>(null);
  useEffect(() => {
    let cancelled = false;
    savedDashboard.current = openDashboard(ensureUiStateMigrated);
    void savedDashboard.current.loaded.then((saved) => {
      if (!cancelled && !layoutEditedRef.current) setDashboardArrangement(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // The ledger row whose tag field is open (its ⋯ menu's "Add tag").

  const [buckets, setBuckets] = useState<Bucket[]>([]);
  const [recurring, setRecurring] = useState<Recurring[]>([]);
  const [recurringMatches, setRecurringMatches] = useState<RecurringMatch[]>([]);
  const [recurringTotals, setRecurringTotals] = useState<RecurringTotals>({
    monthly_expense: "0.00",
    monthly_income: "0.00",
    annual_expense: "0.00",
    annual_income: "0.00",
  });
  const [recurringCandidates, setRecurringCandidates] = useState<RecurringCandidate[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [portfolioHistory, setPortfolioHistory] = useState<PortfolioPoint[]>([]);
  const [allocationTargets, setAllocationTargets] = useState<AllocationTarget[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [dataFileLocation, setDataFileLocation] = useState<string | null>(null);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [livePriceSettings, setLivePriceSettings] = useState<LivePriceSettings | null>(null);
  // Defaults to every feature on (not null) so nothing flashes hidden
  // before this loads — matches how each of these three already behaved
  // before this setting existed.
  const [appSettings, setAppSettings] = useState<AppSettings>({
    apply_to_debt_enabled: true,
    split_purchases_enabled: true,
    envelope_caps_enabled: true,
    rollover_enabled: true,
    auto_link_transfers: false, // the one opt-in switch
    safe_to_spend_enabled: true,
    budget_exclusion_enabled: false,
  });
  const [appSettingsLoaded, setAppSettingsLoaded] = useState(false);

  // Fetch the first screen's code right away and every other view's once the app is idle, so a
  // first visit to any view draws as soon as its data is ready instead of after React's hold-back.
  useEffect(() => {
    void viewLoaders.preload(["dashboard"]);
    const hasIdle = "requestIdleCallback" in window;
    const idle = hasIdle
      ? window.requestIdleCallback(() => void viewLoaders.preloadRest())
      : window.setTimeout(() => void viewLoaders.preloadRest(), 1000);
    return () => (hasIdle ? window.cancelIdleCallback(idle) : window.clearTimeout(idle));
  }, []);
  const [backupCopyDir, setBackupCopyDir] = useState<string | null>(null);
  const [backgroundSettings, setBackgroundSettings] = useState<BackgroundSettings | null>(null);
  useEffect(() => {
    invokeProfile("get_background_settings")
      .then(setBackgroundSettings)
      .catch(() => undefined);
  }, []);
  // Off by default for every profile; only meaningfully different once the profile is protected
  // (decision 9) — shown in Settings unconditionally so the value is already correct if the profile
  // is protected later, rather than hidden and then defaulted for an already-configured profile.
  const [showBillNamesInReminders, setShowBillNamesInReminders] = useState(false);
  useEffect(() => {
    getProfileUiState("show_bill_names_in_reminders")
      .then((v) => setShowBillNamesInReminders(v === "true"))
      .catch(() => undefined);
  }, []);
  async function handleSetShowBillNamesInReminders(enabled: boolean) {
    setShowBillNamesInReminders(enabled);
    try {
      const generation = await getCurrentGeneration();
      await setProfileUiState("show_bill_names_in_reminders", enabled ? "true" : "false", generation);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }
  const refreshBackups = useCallback(async () => {
    setBackups(await invoke<Backup[]>("list_backups"));
    setBackupCopyDir(await invoke<string | null>("get_backup_copy_dir"));
  }, [invoke]);

  const refreshProfiles = useCallback(async () => {
    setProfiles(await invokeProfile("list_profiles"));
  }, []);

  const refreshDataFileLocation = useCallback(async () => {
    setDataFileLocation(await invoke<string>("get_data_file_location"));
  }, [invoke]);

  const refreshLivePriceSettings = useCallback(async () => {
    setLivePriceSettings(await invoke<LivePriceSettings>("get_live_price_settings"));
  }, [invoke]);

  const refreshAppSettings = useCallback(async () => {
    const next = await invoke<AppSettings>("get_app_settings");
    setAppSettings(next);
    setAppSettingsLoaded(true);
  }, [invoke]);

  useEffect(() => {
    refreshDataFileLocation().catch((e) => setStatus(errorMessage(e)));
    refreshBackups().catch((e) => setStatus(errorMessage(e)));
    refreshProfiles().catch((e) => setStatus(errorMessage(e)));
    refreshLivePriceSettings().catch((e) => setStatus(errorMessage(e)));
    refreshAppSettings().catch((e) => setStatus(errorMessage(e)));
  }, [refreshBackups, refreshProfiles, refreshDataFileLocation, refreshLivePriceSettings, refreshAppSettings]);

  // Once live prices are enabled for the active profile, refresh right away
  // and then every 2 hours for as long as the app stays open. Keyed on
  // `enabled` (not an empty-deps mount effect) so flipping the Settings
  // toggle starts/stops this immediately, and re-runs cleanly on every
  // profile-switch remount — a different profile's own enabled state and
  // 2-hour clock take over automatically.
  const REFRESH_INTERVAL_MS = 2 * 60 * 60 * 1000;
  useEffect(() => {
    if (!livePriceSettings?.enabled) return;
    handleRefreshLivePrices();
    const timer = setInterval(handleRefreshLivePrices, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [livePriceSettings?.enabled]);

  async function handleSetTray(enabled: boolean) {
    try {
      await invokeProfile("set_tray_enabled", { enabled });
      if (isPhone()) await invoke("phone_refresh_reminders");
      const settings = await invokeProfile("get_background_settings");
      // Turning the tray off also ends "start at sign-in" — hidden in a tray
      // that isn't there would leave nothing to bring the window back.
      if (!enabled && settings.autostart_enabled) {
        await invokeProfile("set_autostart_enabled", { enabled: false });
        settings.autostart_enabled = false;
      }
      setBackgroundSettings(settings);
      const on = isPhone() ? "Vault Spend will remind you about bills." : "Vault Spend will keep running in the tray and remind you about bills.";
      setStatus(enabled ? on : isPhone() ? "Bill reminders are off." : "Background reminders are off.", "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleSetAutostart(enabled: boolean) {
    try {
      await invokeProfile("set_autostart_enabled", { enabled });
      setBackgroundSettings(await invokeProfile("get_background_settings"));
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleSendTestReminder() {
    try {
      await invoke("send_test_reminder");
      setStatus("Sent a test reminder — check your notifications.", "info");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  const { handleCreateBackupNow, handleSetBackupCopyDir, handleBrowseBackupCopyDir, handleRestoreBackup } = useBackupActions({ invoke, refreshBackups, setStatus, onDataFileChanged });

  async function handleRelocateDataFile() {
    const dir = await open({ directory: true, multiple: false });
    if (!dir || Array.isArray(dir)) return;
    try {
      const newPath = await invoke<string>("relocate_data_file", { newDir: dir });
      onDataFileChanged(`Data file moved to ${newPath} — your old file was left in place, untouched.`);
    } catch (e) {
      setStatus(withRecovery(errorMessageWithDetail(e), "Choose another empty folder and try again."));
    }
  }

  async function handleExportDatabase() {
    const isProtected = profiles.find((profile) => profile.is_active)?.is_password_protected ?? false;
    const path = await save({
      defaultPath: `vaultspend-export-${toLocalIsoDate(new Date())}.${isProtected ? "vaultspend" : "db"}`,
      filters: [
        isProtected
          ? { name: "Vault Spend Protected Package", extensions: ["vaultspend"] }
          : { name: "Vault Spend Database", extensions: ["db"] },
      ],
    });
    if (!path) return;
    try {
      await invoke("export_database", { destination: path });
      setStatus(`Exported a copy to ${path}.`, "success");
    } catch (e) {
      setStatus(withRecovery(errorMessageWithDetail(e), "Your current data wasn't changed. Choose another location and try again."));
    }
  }

  // Locking never disturbs any other profile's data (there is nothing to touch — this just drops
  // the live connection) — StartupGate's own profile-lock-state-changed subscription swaps the
  // screen over to ProfileLockScreen on its own, so there is nothing else to do here afterward.
  const manualLock = useManualProfileLock({
    generation: getCurrentGeneration,
    originGeneration: () => captureManualLockGeneration(profiles.find(profile => profile.is_active)?.id,
      getCurrentGeneration, async () => (await invokeProfile("list_profiles")).find(profile => profile.is_active)?.id),
    lock: lockCurrentProfile,
    dirty: hasObservableUnsavedInput,
    onError: (error) => setStatus(errorMessage(error)),
  });
  const handleLockProfile = manualLock.start;
  // Logging out works for any profile, and asks first in the same way when something isn't saved.
  const manualLogOut = useManualProfileLock({
    generation: getCurrentGeneration,
    originGeneration: () => captureManualLockGeneration(profiles.find(profile => profile.is_active)?.id,
      getCurrentGeneration, async () => (await invokeProfile("list_profiles")).find(profile => profile.is_active)?.id),
    lock: logOut,
    dirty: hasObservableUnsavedInput,
    onError: (error) => setStatus(errorMessage(error)),
  });

  const dashboardRead = useFinancialRead<DashboardSnapshot>();
  const loadDashboard = dashboardRead.refresh;
  const todayKey = toLocalIsoDate();
  const dashboardKey = todayKey + ":" + dependentRevision;
  const dashboardSnapshot = dashboardRead.data?.value.asOf === todayKey ? dashboardRead.data.value : null;
  const lastDashboardKey = useRef<string | null>(null);
  const refreshDashboard = useCallback(async () => {
    try {
      await loadDashboard(dashboardKey, client => client.dashboard());
      lastDashboardKey.current = dashboardKey;
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "superseded") return;
      throw error;
    }
  }, [dashboardKey, loadDashboard]);
  const reportSummaryRead = useFinancialRead<ReportSummarySnapshot>();
  const readReportSummary = reportSummaryRead.refresh;
  const planningRead = useFinancialRead<ReportSummarySnapshot>();
  const loadPlanning = planningRead.refresh;
  const planningSnapshot = planningRead.data?.value.asOf === todayKey ? planningRead.data.value : null;
  const report = dashboardSnapshot?.report ?? null;
  const [status, setStatusState] = useState<{ text: string; kind: StatusKind } | null>(
    initialStatus ? { text: initialStatus, kind: "success" } : null,
  );
  // Wraps the raw state setter so ~90 existing `setStatus(errorMessage(e))` catch
  // blocks stay one-line error reports (kind defaults to "error" there) while
  // confirmations/in-progress messages opt into "success"/"info" explicitly —
  // see the `.status-*` rules in DashboardCards.css for what each kind looks like.
  function setStatus(text: string, kind: StatusKind = "error") {
    setStatusState(text ? { text, kind } : null);
  }

  // Fade a routine status so it doesn't sit there stale; the clock restarts whenever a new message replaces it.
  // An error stays until it is dismissed (statusLifetimeMs), so someone who looked away still sees it.
  useEffect(() => {
    const lifetime = status ? statusLifetimeMs(status.kind) : null;
    if (lifetime === null) return;
    const timer = setTimeout(() => setStatusState(null), lifetime);
    return () => clearTimeout(timer);
  }, [status]);

  // Shown once per install — a fresh AppData folder (a brand-new install,
  // or someone else's computer) has never set this, so it always appears
  // there; dismissing it either way (including clicking outside the
  // dialog) marks it seen so it never comes back on this machine.
  const [showWelcome, setShowWelcome] = useState(() => {
    try {
      return localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) !== "1";
    } catch {
      return false; // storage unavailable — don't block the app with a dialog that can't be dismissed
    }
  });

  function dismissWelcome() {
    setShowWelcome(false);
    try {
      localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, "1");
    } catch {
      // per-viewer preference only — fine to skip if storage is unavailable
    }
  }

  function handleExploreHelpFromWelcome() {
    dismissWelcome();
    setActiveTab("help");
  }

  // Shown once per version — both on a true first install and after every
  // update, since `lastSeenVersion` starts out unset either way. Compared
  // against the actual installed version (`getVersion()`, from
  // tauri.conf.json), not the frontend bundle's own notion of its version,
  // so it reflects what's really running. Nothing shows if this version
  // has no CHANGELOG entry yet.
  const LAST_SEEN_VERSION_KEY = "vaultspend-last-seen-version";
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [whatsNewVersion, setWhatsNewVersion] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const current = await getVersion();
      setAppVersion(current);
      if (!CHANGELOG[current]) return;
      let lastSeen: string | null = null;
      try {
        lastSeen = localStorage.getItem(LAST_SEEN_VERSION_KEY);
      } catch {
        // storage unavailable — show it every launch, harmless
      }
      // Someone opening the phone app for the first time has nothing to compare "new" against.
      if (lastSeen === null && isPhone() && localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) === null) {
        localStorage.setItem(LAST_SEEN_VERSION_KEY, current);
        return;
      }
      if (lastSeen !== current) setWhatsNewVersion(current);
    })();
  }, []);

  function dismissWhatsNew() {
    if (whatsNewVersion) {
      try {
        localStorage.setItem(LAST_SEEN_VERSION_KEY, whatsNewVersion);
      } catch {
        // per-viewer preference only — fine to skip if storage is unavailable
      }
    }
    setWhatsNewVersion(null);
  }

  const [busy, setBusy] = useState(false);
  const {
    newTransactionOpen,
    reviewIds,
    confirmingBulkDelete,
    confirmingBulkFlip,
    undoToast,
    similarToast,
    categoryUndo,
    setCategoryUndo,
    handleUndoCategory,
    bulkTagText,
    setNewTransactionOpen,
    setReviewIds,
    setConfirmingBulkDelete,
    setConfirmingBulkFlip,
    setUndoToast,
    setSimilarToast,
    setBulkTagText,
    handleCategoryChange,
    handleApplyToSimilar,
    handleCreateManualTransaction,
    handleRecategorize,
    handleBulkMemberChange,
    handleBulkSetExcludedFromBudget,
    handleBulkAddTag,
    handleBulkCategoryChange,
    handleBulkDelete,
    handleUndoBulkDelete,
    handleBulkFlipSigns,
    handleAddSelectedToRecurring,
  } = useTransactionBulkActions({ data: transactionData, list: { selectedIds, setSelectedIds }, onStatus: setStatus, onBusy: setBusy, askNewCategory, refreshRecurring: async () => { await refreshRecurring(); } });

  const transactionMove = useTransactionMove({ data: transactionData, accounts, selectedIds, setSelectedIds, onStatus: setStatus });
  // Rows leave the list when it is limited to accounts that do not include the destination.
  const moveHiddenByFilter = transactionMove.dialog && filterAccountIds !== "all" && filterAccountIds.size > 0 && !filterAccountIds.has(transactionMove.dialog.destinationId)
    ? accounts.filter((a) => filterAccountIds.has(a.id)).map((a) => a.name).join(", ")
    : null;

  const [dialog, setDialog] = useState<PendingDialog | null>(null);
  const [pendingSetupImport, setPendingSetupImport] = useState<{
    path: string;
    preview: SetupImportPreview;
    includedAccounts: Set<number>;
    includedCategories: Set<number>;
    includedBudgets: Set<number>;
    includedBuckets: Set<number>;
    includedHoldings: Set<number>;
  } | null>(null);
  const [manageCategoriesOpen, setManageCategoriesOpen] = useState(false);
  // Each More actions › Account move history click asks the history to open (a new number).
  const [moveHistoryRequest, setMoveHistoryRequest] = useState(0);
  const [manageFamilyMembersOpen, setManageFamilyMembersOpen] = useState(false);

  const [pendingExistingDbPath, setPendingExistingDbPath] = useState<string | null>(null);
  const [pendingExistingIsProtected, setPendingExistingIsProtected] = useState(false);
  const [pendingExistingRequiresPassword, setPendingExistingRequiresPassword] = useState(false);
  const [choosingExistingSource, setChoosingExistingSource] = useState(false);
  const [pendingProtectedSwitch, setPendingProtectedSwitch] = useState<{ id: string; name: string } | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const { shouldRender: moreMenuShouldRender, closing: moreMenuClosing } = useDelayedVisibility(moreMenuOpen);

  // Closes the Transactions toolbar's "More" menu on an outside click — same
  // pattern as MoreFiltersPopover/AccountFilterDropdown.
  useEffect(() => {
    if (!moreMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [moreMenuOpen]);

  // Its own independent state from `status` (not a `setStatus(...)` call)
  // so a routine message elsewhere can never clobber an active undo
  // window — see `StatusBanner`'s own comment on the `action` prop.

  // Offered right after fixing one transaction's category, when the rule
  // that fix just taught the app would also re-categorize other, similar
  // transactions already on the books. Own state (like `undoToast`) so a
  // routine status message can't clobber it mid-decision.

  // const [transactionDensity, setTransactionDensityState] = useState<TransactionDensity>(loadTransactionDensity);
  const [transactionDensity] = useState<TransactionDensity>(loadTransactionDensity);
  // Restore this setter with the Transactions density selector below.
  // function setTransactionDensity(next: TransactionDensity) {
  //   setTransactionDensityState(next);
  //   try {
  //     localStorage.setItem(TRANSACTION_DENSITY_STORAGE_KEY, next);
  //   } catch {
  //     // a failed write only means the choice isn't remembered next launch
  //   }
  // }
  // Below this container width (not window width — the sidebar eats into
  // that), Member/Source/Debt/Account/Category move out of the table into
  // a per-row expandable Details panel instead of squeezing every column
  // down until headers overlap and controls clip. One threshold rather
  // than the two the brief sketches (1100px moving Member/Source/Debt,
  // 850px also moving Account/Category) — ledgered as a scope reduction,
  // using the brief's own tighter 850px tier so a genuinely ordinary
  // desktop window (1280px, measured at ~985px content width once the
  // page's own vertical scrollbar is present) stays in the wide layout;
  // this app's own tested widths (1440/1280 wide, 960/800 narrow) don't
  // actually exercise the 850-1100 gap between the brief's two tiers.
  const TRANSACTIONS_NARROW_BREAKPOINT = 850;
  const [transactionsNarrow, setTransactionsNarrow] = useState(false);
  // A plain ref's `.current` doesn't trigger a re-render or effect when it
  // changes, so a `useEffect(..., [])` that reads it at mount time missed
  // the container entirely whenever the app first loaded on a tab other
  // than Transactions (the usual case) — the ledger's own div didn't exist
  // yet, the observer was never attached, and `transactionsNarrow` stayed false
  // forever after. A callback ref re-fires this effect exactly when the
  // div actually mounts (switching onto the tab) or unmounts (off it).
  const [transactionsScrollEl, setTransactionsScrollEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!transactionsScrollEl || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width !== undefined) setTransactionsNarrow(width < TRANSACTIONS_NARROW_BREAKPOINT);
    });
    observer.observe(transactionsScrollEl);
    return () => observer.disconnect();
  }, [transactionsScrollEl]);
  const [detailsOpenId, setDetailsOpenId] = useState<number | null>(null);

  // `usedCategories` now comes straight from the backend's category
  // registry (`list_categories`, refetched alongside the rest of the
  // transaction data) — it already includes the standard suggestions, every budgeted
  // category, and anything created or assigned by hand, so it's the
  // complete, single source of truth for every category picker in the app.
  const categoryOptions = usedCategories;
  const categoryFilterOptions = useMemo(
    () => [
      { value: "all", label: "All categories" },
      { value: UNCATEGORIZED_FILTER, label: "Uncategorized" },
      ...categoryOptions.map((c) => ({ value: c, label: c })),
    ],
    [categoryOptions],
  );

  // Name → explicit icon override, for the handful of places that render a
  // `<CategoryIcon>` against a real stored category (not just a name typed
  // into a picker) — `iconForCategory`'s own keyword guess still applies
  // for any category missing from this map (not yet fetched, or with no
  // explicit icon chosen).
  const categoryIconMap = useMemo(() => {
    const map: Record<string, string | null> = {};
    for (const c of categoryIcons) map[c.name] = c.icon_key;
    return map;
  }, [categoryIcons]);

  // Accounts a payment can be applied toward paying down — loans and
  // credit cards are the two account types that represent debt.
  const debtAccounts = accounts.filter((a) => a.account_type === "loan" || a.account_type === "credit");

  // Each wrapped in useMemo — this app's own state lives almost entirely
  // in this one component, so without memoization these three would
  // rerun on *every* render regardless of cause: a single keystroke into
  // an unrelated inline edit (a tag, a date) would re-filter and re-sort
  // the full transaction array for no reason. Real cost for a multi-year
  // history with thousands of rows.
  const anomalyFlagsByTransaction = useMemo(() => {
    const map = new Map<number, AnomalyFlag[]>();
    for (const flag of anomalyFlags) {
      const existing = map.get(flag.transaction_id);
      if (existing) existing.push(flag);
      else map.set(flag.transaction_id, [flag]);
    }
    return map;
  }, [anomalyFlags]);

  // Suggested transfers (equal-and-opposite amounts in different accounts a
  // few days apart) — fetched whenever the Transactions tab is showing and
  // the data changes, so a fresh import or manual entry surfaces its own.
  const {
    transferReviewOpen,
    setTransferReviewOpen,
    dismissUndoToast,
    setDismissUndoToast,
    transferCandidatePairs,
    autoLinkReviewOpen,
    setAutoLinkReviewOpen,
    autoLinkedPairs,
    handleDismissTransferCandidates,
    handleDismissAllTransferCandidates,
    handleUndoDismissTransferCandidates,
    handleUnlinkTransfer,
    handleLinkSelectedAsTransfer,
    handleLinkTransfers,
    handleMarkAutoLinksReviewed,
  } = useTransactionTransfers({ data: transactionData, transactions, active: activeTab === "ledger", list: { selectedPairForLink, setSelectedIds }, onStatus: setStatus });
  // The Member column shows as soon as there is a person to assign.
  const showMemberCol = shouldShowMemberColumn(familyMembers.length);
  // select, date, description, amount, actions — plus, when not narrow, account, [member], category
  // and source. Debt payments live under the description and in the row's ⋯ menu, not a column.
  const transactionColumnCount = computeTransactionColumnCount(transactionsNarrow, showMemberCol);

  useEffect(() => {
    if (pendingPaymentId === null) return;
    if (activeTab !== "ledger") { setPendingPaymentId(null); return; }
    const index = paymentDisplayIndex(displayTransactions, inLegByOutId, pendingPaymentId);
    if (index < 0) {
      setPendingPaymentId(null);
      setStatus("Payment is no longer available.", "info");
      return;
    }
    const needed = rowsToShowFor(index, shownCount, pageSize);
    if (needed !== shownCount) { setShownCount(needed); return; }
    const rowId = displayTransactions[index].id;
    setDetailsOpenId(rowId);
    setHighlightedPaymentRow(rowId);
    const row = document.querySelector<HTMLElement>(`[data-payment-row="${rowId}"]`);
    row?.focus();
    row?.scrollIntoView({ block: "center" });
    setPendingPaymentId(null);
  }, [pendingPaymentId, activeTab, displayTransactions, inLegByOutId, pageSize, shownCount, setShownCount]);

  useEffect(() => {
    if (highlightedPaymentRow === null) return;
    const timer = setTimeout(() => setHighlightedPaymentRow(null), 5000);
    return () => clearTimeout(timer);
  }, [highlightedPaymentRow]);

  // VS-56: data-theme always names the mode on screen. With System chosen it follows Windows, so each style's
  // own light or dark design applies exactly as if that mode were chosen by hand. The saved choice stays "system".
  const resolvedTheme = useResolvedTheme(theme);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolvedTheme);
  }, [resolvedTheme]);
  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // per-viewer preference only — fine to skip if storage is unavailable
    }
  }, [theme]);

  function setTheme(next: Theme) {
    setThemeState(next);
  }

  // Privacy mode: hides every dollar amount on screen (see privacy.ts). Two
  // per-viewer preferences: the on/off button at the bottom of the sidebar, and an opt-in
  // "also hide whenever this window isn't in front" from Settings.
  const [privacyPrefs, setPrivacyPrefs] = useState<PrivacyPrefs>(loadPrivacyPrefs);
  const [windowFocused, setWindowFocused] = useState(() => document.hasFocus());
  // Only followed while the auto-hide option is on: every focus change is a
  // state change, and App is too big to re-render for nothing each time the
  // window is clicked away from.
  useEffect(() => {
    if (!privacyPrefs.autoHide) return;
    const onFocus = () => setWindowFocused(true);
    const onBlur = () => setWindowFocused(false);
    setWindowFocused(document.hasFocus());
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [privacyPrefs.autoHide]);
  const amountsHidden = privacyPrefs.hidden || (privacyPrefs.autoHide && !windowFocused);
  // Layout effect so the first paint after launch already has amounts hidden.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (!amountsHidden) {
      root.removeAttribute("data-privacy");
      return;
    }
    root.setAttribute("data-privacy", "on");
    return startPrivacyMask(document.body);
  }, [amountsHidden]);
  useEffect(() => {
    savePrivacyPrefs(privacyPrefs);
  }, [privacyPrefs]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-palette", themeStyle);
    try {
      localStorage.setItem(THEME_STYLE_STORAGE_KEY, themeStyle);
    } catch {
      // per-viewer preference only — fine to skip if storage is unavailable
    }
  }, [themeStyle]);

  // Layout effect so a change shows on the next frame, with no flash of the old accent.
  useLayoutEffect(() => {
    applyAppearancePrefs(appearance);
    saveAppearancePrefs(appearance);
  }, [appearance]);

  function setThemeStyle(next: ThemeStyle) {
    setThemeStyleState(next);
  }

  /** `details` left out means no card is at Full detail (a built-in layout); a card that is removed loses its detail. */
  function setLayout(widgets: WidgetId[], widths: CardWidths, details: CardDetails = {}) {
    layoutEditedRef.current = true;
    const next = { widgets, widths: cardWidthsFor(widgets, widths), details: cardDetailsFor(widgets, details) };
    setDashboardArrangement(next);
    saveDashboard(next.widgets, next.widths, savedDashboard.current!.owner, next.details);
  }

  function setLayoutWidgets(next: WidgetId[]) {
    setLayout(next, cardWidths, cardDetails);
  }

  /** Shared by the "+ Add widget" modal and every "Pin to Dashboard" button
   * (Cash Flow's Top merchants/Debt Payoff Planner, Investments' Allocation,
   * Reports' Net Worth by Member) — both are the same action, just reached
   * from a different starting page. A widget already on the layout is a
   * no-op, matching the modal's "Added" (not a second copy). */
  function addWidgetToDashboard(id: WidgetId, announce: boolean) {
    if (!layoutWidgets.includes(id)) {
      setLayoutWidgets([...layoutWidgets, id]);
    }
    if (announce) setStatus("Pinned to Dashboard.", "success");
  }

  const orderedNavItems = navOrder.map((id) => NAV_ITEMS.find((item) => item.id === id)!);

  function handleNavDrop(targetId: Tab) {
    if (!dragNavTab || dragNavTab === targetId) {
      setDragNavTab(null);
      return;
    }
    setNavOrder((prev) => {
      const next = prev.filter((id) => id !== dragNavTab);
      next.splice(next.indexOf(targetId), 0, dragNavTab);
      try {
        localStorage.setItem(NAV_ORDER_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // per-viewer preference only — fine to skip if storage is unavailable
      }
      return next;
    });
    setDragNavTab(null);
  }

  /** The keyboard equivalent of dragging a nav item — mouse-only
   * drag-and-drop has no keyboard path otherwise. Swaps `id` with its
   * neighbor *within its own group* (skipping over any other group's items
   * that sit between them in the flat stored order), matching drag's own
   * same-group-only reordering — see `NAV_ITEMS`'s doc comment. */
  function moveNavItem(id: Tab, direction: -1 | 1) {
    setNavOrder((prev) => {
      const group = NAV_ITEMS.find((n) => n.id === id)?.group;
      const sameGroupIds = prev.filter((navId) => NAV_ITEMS.find((n) => n.id === navId)?.group === group);
      const swapWith = sameGroupIds[sameGroupIds.indexOf(id) + direction];
      if (swapWith === undefined) return prev; // already at that edge of its group
      const next = [...prev];
      const i = next.indexOf(id);
      const j = next.indexOf(swapWith);
      [next[i], next[j]] = [next[j], next[i]];
      try {
        localStorage.setItem(NAV_ORDER_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // per-viewer preference only — fine to skip if storage is unavailable
      }
      return next;
    });
  }

  function askNewAccount(): Promise<NewAccountResult | null> {
    return new Promise((resolve) => setDialog({ kind: "newAccount", resolve }));
  }
  function askNewCategory(): Promise<string | null> {
    return new Promise((resolve) => setDialog({ kind: "newCategory", resolve }));
  }
  function askImportAccount(): Promise<number | "new" | null> {
    return new Promise((resolve) => setDialog({ kind: "importAccount", resolve }));
  }
  function askConfirmInvert(accountName?: string, suggestion?: ImportSignSuggestion, samples?: [string, string][]): Promise<boolean | null> {
    return new Promise((resolve) => setDialog({ kind: "confirmInvert", resolve, accountName, suggestion, samples }));
  }
  function askColumnMap(inspection: ColumnInspection, accountName?: string, changing = false): Promise<ColumnMap | null> {
    return new Promise((resolve) => setDialog({ kind: "columnMapping", resolve, inspection, accountName, changing }));
  }
  function askCsvExportWarning(): Promise<boolean> {
    return new Promise((resolve) => setDialog({ kind: "csvExportWarning", resolve }));
  }

  // A pinned account/bucket/investment-account widget's dead-reference
  // pruning effect (below) needs to tell "this account was deleted" apart
  // from "accounts just haven't loaded yet" — both start out as `[]`
  // before their first fetch resolves, which would otherwise look
  // identical and wipe out every parameterized widget on first paint.
  const accountsLoadedRef = useRef(false);
  // False until the first load of the profile's data has finished (or failed): views wait for it
  // instead of showing their empty states for data that is still on its way.
  const bucketsLoadedRef = useRef(false);
  const holdingsLoadedRef = useRef(false);

  useEffect(() => {
    if (!dataLoaded) return;
    accountsLoadedRef.current = true;
  }, [dataLoaded, dependentRevision]);

  // The first time a profile opens in a new calendar month, every account's
  // balance rolls forward into a fresh baseline and each sinking-fund bucket
  // gets its automatic contribution, and today's point is left on the value
  // chart. That housekeeping runs in the backend as the profile opens (see
  // `startup::after_profile_opened`), so this page never starts a write on its
  // own; it only shows the one-time notes the backend kept for it, and nothing
  // the second time.
  const showMaintenanceSummary = useCallback(async () => {
    const summary = await invoke<MaintenanceSummary>("take_maintenance_summary");
    for (const note of maintenanceNotes(summary, afterSync)) setStatus(note.message, note.kind);
  }, [invoke, afterSync]);

  const refreshBuckets = useCallback(async () => {
    setBuckets(await invoke<Bucket[]>("list_buckets"));
    bucketsLoadedRef.current = true;
  }, [invoke]);

  // A goal that follows an account's balance gets its figure from the backend
  // as of when the goals were read, so when the accounts are re-read (a
  // transaction added, edited or deleted) its card has to be read again too —
  // otherwise Goals keeps the old total until the app is reopened.
  useEffect(() => {
    if (!bucketsLoadedRef.current || !buckets.some((b) => b.tracks_account)) return;
    refreshBuckets().catch((e) => setStatus(errorMessage(e)));
    // Deliberately keyed on `accounts` alone: `refreshBuckets` replaces `buckets`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts]);

  const checkSinkingFundContributions = useCallback(async () => {
    const applied = await invoke<SinkingFundContribution[]>("check_sinking_fund_contributions");
    if (applied.length > 0) {
      const names = applied.map((a) => a.bucket_name);
      setStatus(contributionMessage(names), "success");
    }
  }, [invoke]);

  const refreshRecurring = useCallback(async () => {
    await publishRead(() => invoke<Recurring[]>("list_recurring"), setRecurring);
  }, [invoke]);

  const refreshRecurringMatches = useCallback(async () => {
    await publishRead(() => invoke<RecurringMatch[]>("recurring_matches"), setRecurringMatches);
  }, [invoke]);

  // Matches depend on the transactions as much as on the recurring list, so
  // they're re-read whenever a screen that shows them opens rather than
  // tracked through every import and edit.
  useEffect(() => {
    if (activeTab === "recurring" || activeTab === "dashboard") {
      void observeRead(refreshRecurringMatches, (e) => setStatus(errorMessage(e)));
    }
  }, [activeTab, refreshRecurringMatches, dependentRevision]);

  const refreshRecurringTotals = useCallback(async () => {
    await publishRead(() => invoke<RecurringTotals>("recurring_totals"), setRecurringTotals);
  }, [invoke]);

  const refreshRecurringCandidates = useCallback(async () => {
    await publishRead(() => invoke<RecurringCandidate[]>("list_recurring_candidates"), setRecurringCandidates);
  }, [invoke]);

  useEffect(() => {
    if (activeTab === "recurring" && dataLoaded) refreshRecurringCandidates().catch(e => setStatus(errorMessage(e)));
  }, [activeTab, dataLoaded, dependentRevision, refreshRecurringCandidates]);

  const refreshAssets = useCallback(async () => {
    setAssets(await invoke<Asset[]>("list_assets"));
  }, [invoke]);

  const refreshHoldings = useCallback(async () => {
    setHoldings(await invoke<Holding[]>("list_holdings"));
    setPortfolioHistory(await invoke<PortfolioPoint[]>("portfolio_history"));
    setAllocationTargets(await invoke<AllocationTarget[]>("list_allocation_targets"));
    holdingsLoadedRef.current = true;
  }, [invoke]);

  // A pinned account/bucket/investment-account widget outlives the record
  // it points at — deleting that account or bucket (or losing its last
  // holding) shouldn't leave a dead, invisible entry sitting in the saved
  // layout forever, so drop it here once the data confirms it's gone.
  useEffect(() => {
    if (!accountsLoadedRef.current || !bucketsLoadedRef.current || !holdingsLoadedRef.current) return;
    const accountIds = new Set(accounts.map((a) => a.id));
    const bucketIds = new Set(buckets.map((b) => b.id));
    const investmentAccountNames = new Set(holdings.map((h) => h.account_name));
    const pruned = layoutWidgets.filter((id) => {
      const parsed = parseWidgetId(id);
      if (parsed.kind === "account") return accountIds.has(parsed.targetId);
      if (parsed.kind === "bucket") return bucketIds.has(parsed.targetId);
      if (parsed.kind === "investment") return investmentAccountNames.has(parsed.accountName);
      return true;
    });
    if (pruned.length !== layoutWidgets.length) setLayout(pruned, cardWidths, cardDetails);
  }, [accounts, buckets, holdings, layoutWidgets, cardWidths, cardDetails]);

  // VS-119: each Cash Flow figure is kept with what it was read for. The page shows the latest one held; a
  // Dashboard card only gets one that matches the current selection.
  const cashFlowRead = useKeyedRead<CashFlow>();
  const loadCashFlow = cashFlowRead.load;
  const cashFlow = cashFlowRead.held?.value ?? null;
  // Defaults to the shorter preset so a newer account (with only a month or
  // two of real history) doesn't open Cash Flow to a chart that's mostly
  // empty months — a user with a longer history can still switch to 6.
  const { cashFlowRange, compareLastYear } = reportSelections;
  const yoyRead = useKeyedRead<YoyCashFlow>();
  const loadYoy = yoyRead.load;
  const yoyCashFlow = yoyRead.held?.value ?? null;

  const refreshCashFlow = useCallback(
    (months: number) => loadCashFlow(String(months), () => invoke<CashFlow>("get_cash_flow", { months })),
    [invoke, loadCashFlow],
  );

  // Same trailing window get_cash_flow already shows, paired against the
  // identical span exactly one year earlier.
  const refreshYoy = useCallback((months: number) => {
    const today = new Date();
    const toYear = today.getFullYear();
    const toMonth = today.getMonth() + 1;
    let fromYear = toYear;
    let fromMonth = toMonth - (months - 1);
    while (fromMonth <= 0) {
      fromMonth += 12;
      fromYear -= 1;
    }
    return loadYoy(String(months), () => invoke<YoyCashFlow>("year_over_year_cash_flow", { fromYear, fromMonth, toYear, toMonth }));
  }, [invoke, loadYoy]);

  const [monthDetail, setMonthDetail] = useState<MonthExpenseDetail | null>(null);

  async function handleMonthClick(year: number, month: number) {
    try {
      setMonthDetail(await invoke<MonthExpenseDetail>("month_expense_detail", { year, month }));
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  // "Top categories"/"Top merchants" are scoped to one month at a time —
  // deliberately separate from the bar chart's trailing 3/6-month window
  // above, and defaulting to the current month rather than that window's
  // aggregate. `cash_flow_for_range` already computes both for an
  // arbitrary month range; passing the same month as both ends of the
  // range gets exactly one month's breakdown with no new backend code.
  const topCategoriesMonth = topMerchantsMonthFor(reportSelections.topMerchantsMonth, new Date());
  // Uncapped per-category spend for the month right before the one being
  // viewed — a category can be in the *current* month's top 6 without
  // having been in the *prior* month's, so this can't come from that
  // month's own (also-capped) top_categories list.
  const monthRead = useKeyedRead<{ current: CashFlow; previous: CategoryAmount[] }>();
  const loadMonth = monthRead.load;
  const topCategoriesData = monthRead.held?.value.current ?? null;
  const previousMonthCategorySpending = monthRead.held?.value.previous ?? NO_CATEGORY_SPENDING;

  const refreshTopCategories = useCallback((year: number, month: number) => {
    let prevYear = year;
    let prevMonth = month - 1;
    if (prevMonth < 1) {
      prevMonth = 12;
      prevYear -= 1;
    }
    return loadMonth(`${year}-${month}`, async () => {
      const [current, previous] = await Promise.all([
        invoke<CashFlow>("cash_flow_for_range", { fromYear: year, fromMonth: month, toYear: year, toMonth: month }),
        invoke<CategoryAmount[]>("category_spending_for_month", { year: prevYear, month: prevMonth }),
      ]);
      return { current, previous };
    });
  }, [invoke, loadMonth]);

  const forecastDays = forecastDaysFor(reportSelections.forecastDays, new Date());
  const forecastRead = useKeyedRead<BillAwareForecast>();
  const loadForecast = forecastRead.load;
  const forecastData = forecastRead.held?.value ?? null;

  const refreshForecast = useCallback(
    (days: number) => loadForecast(String(days), () => invoke<BillAwareForecast>("bill_aware_forecast", { days })),
    [invoke, loadForecast],
  );

  // The Dashboard's "Safe to spend" needs a horizon long enough to reach the
  // next paycheck (monthly pay is up to ~35 days out) — its own fetch, since
  // the Cash Flow tab's forecast window is whatever length the user picked.
  const [safeToSpendForecast, setSafeToSpendForecast] = useState<BillAwareForecast | null>(null);
  useEffect(() => {
    if (!appSettingsLoaded || !appSettings.safe_to_spend_enabled || activeTab !== "dashboard" || !layoutWidgets.includes("safe_to_spend")) return;
    let cancelled = false;
    invoke<BillAwareForecast>("bill_aware_forecast", { days: 45 })
      .then((f) => {
        if (!cancelled) setSafeToSpendForecast(f);
      })
      .catch(() => {
        /* the widget just doesn't render — never worth an error banner */
      });
    return () => {
      cancelled = true;
    };
  }, [invoke, activeTab, appSettingsLoaded, appSettings.safe_to_spend_enabled, layoutWidgets, transactions, recurring, accounts]);

  // After an entry, import or sync changes the figures, see whether any switched-on alert now applies.
  useEffect(() => {
    void invoke("check_alerts")?.catch(() => {});
  }, [invoke, transactions, recurring]);

  // The Dashboard's Cash Flow cards wait for the saved choices, so none is read for a default that is then replaced.
  const cardsReady = activeTab === "dashboard" && savedChoices !== "loading";
  useEffect(() => {
    const onPage = activeTab === "cashflow";
    // The Dashboard's cards (VS-119) use the same reads, each only while a card drawn from it is on the layout.
    const cards = cardsReady ? cashFlowNeeds(layoutWidgets) : null;
    // A failed read is a status message on the page; on the Dashboard only its card says so.
    const failed = (e: unknown) => {
      if (onPage) setStatus(errorMessage(e));
    };
    if (onPage || cards?.cashFlow) refreshCashFlow(cashFlowRange).catch(failed);
    // The card does not depend on the page's compare switch, and never changes it.
    if ((onPage && compareLastYear) || cards?.yoy) refreshYoy(cashFlowRange).catch(failed);
    if (onPage || cards?.forecast) refreshForecast(forecastDays).catch(failed);
    // Always `topCategoriesMonth`'s (default: current month) figures.
    if (onPage || cards?.month) refreshTopCategories(topCategoriesMonth.year, topCategoriesMonth.month).catch(failed);
  }, [
    activeTab,
    cardsReady,
    cashFlowRange,
    dependentRevision,
    compareLastYear,
    topCategoriesMonth.year,
    topCategoriesMonth.month,
    forecastDays,
    layoutWidgets,
    refreshCashFlow,
    refreshYoy,
    refreshTopCategories,
    refreshForecast,
  ]);

  const netWorthHistory=dashboardSnapshot?.netWorth??[];
  const accountContributionDeltas=dashboardSnapshot?.contributions??[];
  const spendingThisMonth=dashboardSnapshot?.spending??[];
  // VS-46: a category watch's usual month comes from Budget's per-category spending for the 3 full months before
  // this one, fetched only while one is on the Dashboard.
  const [watchCategoryHistory, setWatchCategoryHistory] = useState<CategoryAmount[][] | null>(null);
  // VS-118: the Reports cards share one snapshot (for the range Reports last used) and one comparisons read,
  // each fetched only while the Dashboard is showing a card that needs it.
  const dashboardReportRead = useFinancialRead<ReportSnapshot>();
  const loadDashboardReport = dashboardReportRead.refresh;
  const dashboardRange = presetRange(reportSelections.reportsPreset, new Date());
  const dashboardRangeKey = `${dashboardRange.from.year}-${dashboardRange.from.month}..${dashboardRange.to.year}-${dashboardRange.to.month}`;
  const wantsReportSnapshot = activeTab === "dashboard" && snapshotNeeded(layoutWidgets);
  useEffect(() => {
    if (!wantsReportSnapshot) return;
    const { from, to } = presetRange(reportSelections.reportsPreset, new Date());
    loadDashboardReport(dashboardRangeKey, (client) => client.report(from.year, from.month, to.year, to.month)).catch(() => {});
  }, [wantsReportSnapshot, dashboardRangeKey, reportSelections.reportsPreset, dependentRevision, loadDashboardReport]);
  const dashboardReportSnapshot = dashboardReportRead.data?.key === dashboardRangeKey ? dashboardReportRead.data.value : null;
  const dashboardReportLoading = wantsReportSnapshot && !dashboardReportSnapshot && dashboardReportRead.state?.error == null;
  const dashboardReportFailed = wantsReportSnapshot && dashboardReportRead.state?.key === dashboardRangeKey && dashboardReportRead.state.error != null;
  // VS-119: "Six months at a glance" reads the same report as the page's section, for the six months ending this one.
  const sixMonthsRead = useFinancialRead<ReportSnapshot>();
  const loadSixMonths = sixMonthsRead.refresh;
  const sixMonthsRange = presetRange("last_6", new Date());
  const sixMonthsKey = `${sixMonthsRange.from.year}-${sixMonthsRange.from.month}..${sixMonthsRange.to.year}-${sixMonthsRange.to.month}`;
  const wantsSixMonths = cardsReady && cashFlowNeeds(layoutWidgets).sixMonths;
  useEffect(() => {
    if (!wantsSixMonths) return;
    const { from, to } = presetRange("last_6", new Date());
    loadSixMonths(sixMonthsKey, (client) => client.report(from.year, from.month, to.year, to.month)).catch(() => {});
  }, [wantsSixMonths, sixMonthsKey, dependentRevision, loadSixMonths]);
  // VS-119: the debt card's plan, asked for only when every included debt has a saved minimum payment.
  const debtPlanRead = useKeyedRead<DebtPayoffPlan>();
  const loadDebtPlan = debtPlanRead.load;
  const debtArgs = debtPlanArgs(accounts, reportSelections.debt);
  const debtKey = debtPlanKey(accounts, debtArgs);
  const wantsDebtPlan = cardsReady && cashFlowNeeds(layoutWidgets).debtPlan;
  useEffect(() => {
    if (!wantsDebtPlan || !debtKey || !debtArgs) return;
    loadDebtPlan(debtKey, () => invoke<DebtPayoffPlan>("debt_payoff_projection", debtArgs)).catch(() => {});
    // debtKey covers debtArgs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoke, wantsDebtPlan, debtKey, dependentRevision, loadDebtPlan]);
  const monthKey = `${topCategoriesMonth.year}-${topCategoriesMonth.month}`;
  const cardMonth = valueFor(monthRead.held, monthKey);
  const cashFlowCards: CashFlowCardsData = {
    range: cashFlowRange,
    cashFlow: valueFor(cashFlowRead.held, String(cashFlowRange)),
    yoy: valueFor(yoyRead.held, String(cashFlowRange)),
    forecastDays,
    forecast: valueFor(forecastRead.held, String(forecastDays)),
    month: topCategoriesMonth,
    monthData: cardMonth?.current ?? null,
    previousMonthSpending: cardMonth?.previous ?? NO_CATEGORY_SPENDING,
    sixMonths: valueFor(sixMonthsRead.data, sixMonthsKey),
    debt: reportSelections.debt,
    debtPlan: valueFor(debtPlanRead.held, debtKey),
    failed: {
      cashFlow: cashFlowRead.failedKey === String(cashFlowRange),
      yoy: yoyRead.failedKey === String(cashFlowRange),
      forecast: forecastRead.failedKey === String(forecastDays),
      month: monthRead.failedKey === monthKey,
      sixMonths: sixMonthsRead.state?.key === sixMonthsKey && sixMonthsRead.state.error != null,
      // With the saved minimum payments unread, the debt card cannot say whether any is missing.
      debtPlan: savedChoices === "failed" || (debtKey !== null && debtPlanRead.failedKey === debtKey),
    },
  };
  // VS-120: the Investments cards use the holdings data the page already holds; only "Money put in" reads its own.
  const moneyPutIn = useMoneyPutIn(invoke, cardsReady, layoutWidgets, dependentRevision);
  const investmentCards: InvestmentCardsData = {
    holdings,
    history: portfolioHistory,
    targets: allocationTargets,
    goal: reportSelections.goalProjection,
    livePrices: livePriceSettings && { enabled: livePriceSettings.enabled, lastTried: livePriceSettings.last_refreshed_at },
    ...moneyPutIn,
  };
  // VS-121: the Household cards are about today's month, not the one Budget and Household are showing.
  const householdMonth = useHouseholdMonth(cardsReady, layoutWidgets, dependentRevision, new Date());
  const relatedErrors = bannerErrors(applicationCalls.errors);
  const comparisonsGeneration = useGeneration();
  const [comparisonsFailed, setComparisonsFailed] = useState(false);
  const [dashboardComparisons, setDashboardComparisons] = useState<ComparisonsReport | null>(null);
  const [dashboardComparisonsConfigured, setDashboardComparisonsConfigured] = useState<boolean | null>(null);
  const [comparisonsReload, setComparisonsReload] = useState(0);
  const comparisonsRequest = useRef(0);
  // Set once a read has come back, so a reload keeps showing the last figures instead of flashing "Loading…".
  const comparisonsHeld = useRef(false);
  const wantsComparisons = activeTab === "dashboard" && comparisonsNeeded(layoutWidgets);
  useEffect(() => {
    if (comparisonsGeneration === null || !wantsComparisons) return;
    const id = ++comparisonsRequest.current;
    setComparisonsFailed(false);
    if (!comparisonsHeld.current) setDashboardComparisonsConfigured(null);
    Promise.all([getComparisons(comparisonsGeneration), getComparisonSetup(comparisonsGeneration)])
      .then(([response, setup]) => {
        if (id !== comparisonsRequest.current) return;
        // The two reads are separate calls; if the setup moved between them, read again.
        if (setup.revision !== response.setupRevision) setComparisonsReload((n) => n + 1);
        else {
          const loaded = comparisonsFromResponse(response);
          setDashboardComparisons(loaded.report);
          setDashboardComparisonsConfigured(loaded.configured);
          comparisonsHeld.current = true;
          setComparisonsFailed(loaded.failed);
        }
      })
      .catch(() => {
        if (id === comparisonsRequest.current) setComparisonsFailed(true);
      });
  }, [comparisonsGeneration, wantsComparisons, comparisonsReload, accounts, transactions, assets, familyMembers]);
  const watchesACategory = layoutWidgets.some((id) => id.startsWith("watch:category:"));
  useEffect(() => {
    if (activeTab !== "dashboard" || !watchesACategory) return;
    let cancelled = false;
    Promise.all(
      watchMonths(new Date()).previous.map((m) => invoke<CategoryAmount[]>("category_spending_for_month", { year: m.year, month: m.month })),
    )
      .then((months) => {
        if (!cancelled) setWatchCategoryHistory(months);
      })
      .catch((e) => setStatus(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [invoke, activeTab, watchesACategory, dependentRevision]);
  const dashboardBudgetAlerts=dashboardSnapshot?.alerts??[];
  const dashboardInsights=dashboardSnapshot?.insights??[];
  const avgMonthlySpend = activeTab === "buckets" ? planningSnapshot?.averageSpend ?? "0" : dashboardSnapshot?.averageSpend ?? "0";
  useEffect(() => {
    if ((activeTab === "buckets" || newTransactionOpen) && dataLoaded)
      void loadPlanning(dashboardKey, client => client.reportSummary()).catch(error => {
        if (!(error && typeof error === "object" && "code" in error && error.code === "superseded")) setStatus(errorMessage(error));
      });
  }, [activeTab, newTransactionOpen, dataLoaded, dashboardKey, loadPlanning]);
  const now = new Date();
  const [budgetYear, setBudgetYear] = useState(now.getFullYear());
  const [budgetMonthNum, setBudgetMonthNum] = useState(now.getMonth() + 1);
  useEffect(() => {
    if (activeTab !== "dashboard" && activeTab !== "accounts") {
      lastDashboardKey.current = null;
      return;
    }
    if (dataLoaded && lastDashboardKey.current !== dashboardKey)
      void refreshDashboard().catch(error => setStatus(errorMessage(error)));
  }, [activeTab, dataLoaded, dashboardKey, refreshDashboard]);

  // Launch-time bill-due check — not a background reminder (this only runs
  // when the app is actually open), and deliberately no backend command:
  // it filters `recurring` data the app already loaded. Deduped per
  // install via localStorage (same pattern as theme/nav-order/welcome-seen)
  // so a bill isn't re-notified every single launch on the same day.
  useEffect(() => {
    if (recurring.length === 0) return;
    // With background reminders on the backend sends these (once per due
    // date, window open or not), so this launch-time path steps aside — and
    // waits until it knows which case it's in.
    if (backgroundSettings === null || backgroundSettings.tray_enabled) return;
    const DUE_SOON_DAYS = 3;

    (async () => {
      const todayIso = toLocalIsoDate();
      const today = new Date(todayIso);
      const dueSoon = recurring.filter((r) => {
        if (parseFloat(r.amount) >= 0) return false; // bills only, not income
        const daysUntil = (new Date(r.next_date).getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
        return daysUntil >= 0 && daysUntil <= DUE_SOON_DAYS;
      });
      if (dueSoon.length === 0) return;

      const generation = await ensureUiStateMigrated().catch(() => getCurrentGeneration().catch(() => 0));
      let notified: Record<string, string> = {};
      try {
        notified = JSON.parse((await getProfileUiState("notified_bills")) ?? "{}");
      } catch {
        notified = {};
      }
      const toNotify = dueSoon.filter((r) => notified[String(r.id)] !== todayIso);
      if (toNotify.length === 0) return;

      let granted = await isPermissionGranted();
      if (!granted) {
        granted = (await requestPermission()) === "granted";
      }
      if (!granted) return;

      const isPasswordProtected = profiles.find((p) => p.is_active)?.is_password_protected ?? false;
      const showNames = !isPasswordProtected || showBillNamesInReminders;
      for (const r of toNotify) {
        const body = showNames ? `${r.merchant} — ${formatAmount(r.amount)} due ${formatDisplayDate(r.next_date)}` : "A bill is due soon.";
        sendNotification({ title: "Upcoming bill", body });
        notified[String(r.id)] = todayIso;
      }
      try {
        await setProfileUiState("notified_bills", JSON.stringify(notified), generation);
      } catch {
        // a missed dedup write just means this bill might notify again next launch, not a
        // functional failure worth surfacing to the user.
      }
    })();
  }, [recurring, backgroundSettings, profiles, showBillNamesInReminders]);

  const budgetRead = useFinancialRead<BudgetSnapshot>();
  const loadBudget = budgetRead.refresh;
  const budgetMonthKey = `${budgetYear}-${budgetMonthNum}`;
  const budgetSnapshot = budgetRead.data?.key === budgetMonthKey ? budgetRead.data.value : null;
  const budgetMonthActuals = budgetSnapshot?.actuals ?? [];
  const budgetTotals = budgetSnapshot?.budgetTotals ?? null;
  const budgetAlerts = budgetSnapshot?.alerts ?? [];
  const memberBudgetActuals = budgetSnapshot?.members ?? [];
  const refreshBudgetMonthActuals = useCallback(async (year: number, month: number) => {
    try {
      await loadBudget(`${year}-${month}`, client => client.budget(year, month));
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "superseded") return;
      throw error;
    }
  }, [loadBudget]);
  const refreshMemberBudgetActuals = refreshBudgetMonthActuals;

  // Memoized so `BudgetRow`'s fetch-on-mount effect (keyed on this
  // function's identity, see BudgetView.tsx) only refires when the viewed
  // month actually changes — not on every unrelated App re-render.
  const handleFetchBudgetTrend = useCallback(
    async (category: string): Promise<{ month: string; actual: string }[]> => {
      try {
        return await invoke<{ month: string; actual: string }[]>("budget_actuals_trend", {
          category,
          year: budgetYear,
          month: budgetMonthNum,
          months: 4,
        });
      } catch {
        return []; // decorative sparkline only — swallow errors rather than interrupting the row
      }
    },
    [invoke, budgetYear, budgetMonthNum],
  );

  useEffect(() => {
    // The housekeeping already ran before this page mounted, so the reads below
    // don't have to wait for it.
    showMaintenanceSummary().catch((e) => setStatus(errorMessage(e)));
    refresh().catch((e) => setStatus(errorMessage(e)));
    refreshBuckets().catch((e) => setStatus(errorMessage(e)));
    refreshRecurring().catch((e) => setStatus(errorMessage(e)));
    refreshRecurringTotals().catch((e) => setStatus(errorMessage(e)));
    refreshHoldings().catch((e) => setStatus(errorMessage(e)));
    refreshAssets().catch((e) => setStatus(errorMessage(e)));
  }, [
    showMaintenanceSummary,
    refresh,
    refreshBuckets,
    refreshRecurring,
    refreshRecurringTotals,
    refreshHoldings,
    refreshAssets,
  ]);

  // A phone's changes land on this computer while the page is open, so read everything again.
  useEffect(() => {
    const reload = () => {
      // No command ran on this computer, so an open illustration has to be told.
      notifyDataWrite("phone-changes-applied");
      for (const read of [refresh, refreshBuckets, refreshRecurring, refreshRecurringTotals, refreshHoldings, refreshAssets])
        read().catch((e) => setStatus(errorMessage(e)));
    };
    const stop = Promise.resolve()
      .then(() => listen("phone-changes-applied", reload))
      .catch(() => undefined);
    return () => void stop.then((unlisten) => unlisten?.()).catch(() => undefined);
  }, [refresh, refreshBuckets, refreshRecurring, refreshRecurringTotals, refreshHoldings, refreshAssets]);

  useEffect(() => {
    // the Budget tab browses arbitrary months, independent of Reports'
    // fixed "current month" view — refetch whenever the tab is open or
    // the selected month changes
    if (activeTab === "budget") {
      refreshBudgetMonthActuals(budgetYear, budgetMonthNum).catch((e) => setStatus(errorMessage(e)));
    }
  }, [activeTab, budgetYear, budgetMonthNum, refreshBudgetMonthActuals, dependentRevision]);

  useEffect(() => {
    // Household reuses Budget's own month cursor rather than a second
    // independent one, so the two tabs always agree on which month is
    // being looked at.
    if (activeTab === "household") {
      refreshMemberBudgetActuals(budgetYear, budgetMonthNum).catch((e) => setStatus(errorMessage(e)));
    }
  }, [activeTab, budgetYear, budgetMonthNum, refreshMemberBudgetActuals, dependentRevision]);

  function handlePrevBudgetMonth() {
    if (budgetMonthNum === 1) {
      setBudgetYear((y) => y - 1);
      setBudgetMonthNum(12);
    } else {
      setBudgetMonthNum((m) => m - 1);
    }
  }

  function handleNextBudgetMonth() {
    if (budgetMonthNum === 12) {
      setBudgetYear((y) => y + 1);
      setBudgetMonthNum(1);
    } else {
      setBudgetMonthNum((m) => m + 1);
    }
  }

  const budgetMonthLabel = new Date(budgetYear, budgetMonthNum - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });

  // The Budget tab's month-nav'd period ("YYYY-MM") — every set/delete
  // below is scoped to exactly this month, on purpose: editing a budget
  // must never move a different month's numbers (see BudgetView).
  const budgetPeriod = `${budgetYear}-${String(budgetMonthNum).padStart(2, "0")}`;

  // ---- Month-end review -------------------------------------------------
  const [reviewedMonths, setReviewedMonths] = useState<string[]>([]);
  const [monthReview, setMonthReview] = useState<MonthReview | null>(null);
  const refreshReviewedMonths = useCallback(async () => {
    setReviewedMonths(await invoke<string[]>("list_reviewed_months"));
  }, [invoke]);
  useEffect(() => {
    refreshReviewedMonths().catch((e) => setStatus(errorMessage(e)));
  }, [refreshReviewedMonths]);
  const monthReviewOffer = useMemo(
    () => monthReviewDue({ today: new Date(), reviewedMonths, transactions }),
    [reviewedMonths, transactions],
  );

  async function handleOpenMonthReview(year: number, month: number) {
    try {
      setMonthReview(await invoke<MonthReview>("month_review", { year, month }));
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleFinishMonthReview() {
    if (!monthReview) return;
    try {
      await invoke("set_month_reviewed", { year: monthReview.year, month: monthReview.month });
      await refreshReviewedMonths();
      setStatus(`${new Date(monthReview.year, monthReview.month - 1, 1).toLocaleDateString("en-US", { month: "long" })} review finished.`, "success");
      setMonthReview(null);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  function handleReviewCategorize() {
    if (!monthReview) return;
    const mm = String(monthReview.month).padStart(2, "0");
    const lastDay = new Date(monthReview.year, monthReview.month, 0).getDate();
    setFilterCategory(UNCATEGORIZED_FILTER);
    setFilterFrom(`${monthReview.year}-${mm}-01`);
    setFilterTo(`${monthReview.year}-${mm}-${String(lastDay).padStart(2, "0")}`);
    setMonthReview(null);
    setActiveTab("ledger");
  }

  // ---- Import review inbox ---------------------------------------------
  // `inboxRequest`: ids to open the inbox on once the data behind them has
  // loaded (null = nothing pending). `inbox`: the fixed list the open dialog
  // works through.
  const [inboxRequest, setInboxRequest] = useState<Set<number> | null>(null);
  const skipUncategorized = useRef(false);
  const [inbox, setInbox] = useState<InboxItem[] | null>(null);
  // Watched-folder imports (VS-102): the queue of exports waiting for review and Folder activity.
  const folderImports = useFolderImports({ active: dataLoaded });
  const [folderActivityOpen, setFolderActivityOpen] = useState(false);
  const importReview = useImportReview({
    call: callTransaction,
    accounts,
    busy,
    setBusy,
    setStatus,
    refresh: async () => { await refresh(); },
    onImported: (ids, leftUncategorized) => {
      // Having just chosen "leave uncategorized", a phone shouldn't be asked the same thing again.
      skipUncategorized.current = leftUncategorized && isPhone();
      setInboxRequest(new Set(ids));
    },
    onFolderChanged: () => void folderImports.refresh(),
  });
  const inboxCount = useMemo(() => buildInbox({ transactions, flags: anomalyFlags, scopeIds: null }).length, [transactions, anomalyFlags]);
  useEffect(() => {
    if (!inboxRequest) return;
    const loaded = new Set(transactions.map((t) => t.id));
    if (![...inboxRequest].every((id) => loaded.has(id))) return; // the import hasn't been read back yet
    setInboxRequest(null);
    let items = buildInbox({ transactions, flags: anomalyFlags, scopeIds: inboxRequest });
    if (skipUncategorized.current) items = withoutUncategorizedOnly(items);
    if (items.length > 0) setInbox(items);
  }, [inboxRequest, transactions, anomalyFlags]);

  function openInbox() {
    const items = buildInbox({ transactions, flags: anomalyFlags, scopeIds: null });
    if (items.length > 0) setInbox(items);
  }

  async function handleInboxSetCategory(id: number, category: string) {
    try {
      await callTransaction("correct_category", { id, category });
    } catch (e) {
      setStatus(errorMessage(e));
      throw e;
    }
  }

  async function handleInboxDelete(id: number) {
    try {
      const deleted = await callTransaction<number[]>("bulk_delete_transactions", { ids: [id] });
      setUndoToast({ text: `Deleted ${deleted.length} transaction${deleted.length === 1 ? "" : "s"}.`, ids: deleted });
    } catch (e) {
      setStatus(errorMessage(e));
      throw e;
    }
  }

  async function handleInboxDismiss(id: number, kinds: ("large" | "duplicate")[]) {
    try {
      for (const kind of kinds) await callTransaction("dismiss_anomaly_flag", { transactionId: id, kind });
    } catch (e) {
      setStatus(errorMessage(e));
      throw e;
    }
  }

  async function closeInbox() {
    setInbox(null);
    await refresh(); // the edits were made one at a time behind the dialog
  }

  // ---- Command palette + keyboard shortcuts ------------------------------
  const [accountDetailId, setAccountDetailId] = useState<number | null>(null);
  const accountDetail = accountDetailId === null ? null : (accounts.find((a) => a.id === accountDetailId) ?? null);
  // Set when a Details page was opened from another tab (the Investments summary), so Back returns there.
  const [detailReturnTab, setDetailReturnTab] = useState<Tab | null>(null);
  // Set when an account row's "Reconcile with a statement" opened the page: it opens at that card.
  const [detailFocus, setDetailFocus] = useState<"reconcile" | null>(null);
  // Set when the To do "Check accounts" row opened Accounts: list only the idle accounts until "Show all accounts".
  const [accountsIdleOnly, setAccountsIdleOnly] = useState(false);
  useEffect(() => {
    // The account page belongs to the Accounts tab; leaving it closes the page.
    if (activeTab !== "accounts") {
      setAccountDetailId(null);
      setDetailReturnTab(null);
      setAccountsIdleOnly(false);
    }
  }, [activeTab]);
  const idleAccountDaysById = useMemo(
    () => Object.fromEntries(idleAccountDays(accounts, transactions, new Date())),
    [accounts, transactions],
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  function focusTransactionSearch() {
    setActiveTab("ledger");
    // The Transactions filters mount with the tab; give them a moment.
    window.setTimeout(() => document.querySelector<HTMLInputElement>('input[aria-label="Search description"]')?.focus(), 60);
  }

  useEffect(() => {
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
    }
    function onKeyDown(e: KeyboardEvent) {
      const dialogOpen = document.querySelector('[role="dialog"]') !== null;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        // Another dialog is up: leave it alone. The palette itself toggles off.
        if (!dialogOpen || paletteOpen) setPaletteOpen((open) => !open);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || dialogOpen || isTyping(e.target)) return;
      if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setNewTransactionOpen(true);
      } else if (e.key === "/") {
        e.preventDefault();
        focusTransactionSearch();
      } else if (e.key === "?") {
        e.preventDefault();
        setShortcutsOpen(true);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [paletteOpen, setNewTransactionOpen]);

  // On the computer's copy a phone leaves out what only the computer can do.
  const phoneCopy = usePhoneCopy();

  // Recent transactions only — the palette filters on every keystroke.
  const paletteEntries = useMemo<PaletteEntry[]>(() => {
    const entries: PaletteEntry[] = [];
    for (const item of [...orderedNavItems, ...PINNED_NAV_ITEMS]) {
      entries.push({ id: `tab:${item.id}`, kind: "tab", label: item.label });
    }
    entries.push(
      { id: "action:add", kind: "action", label: "Add transaction", keywords: "new create expense income" },
      { id: "action:import", kind: "action", label: "Import transactions", keywords: "csv excel xlsx ofx qfx qif file bank statement" },
      { id: "action:privacy", kind: "action", label: privacyPrefs.hidden ? "Show amounts" : "Hide amounts", keywords: "privacy mask hide blur" },
      { id: "action:review", kind: "action", label: "Review last month", keywords: "month end close out check-in" },
      { id: "action:backup", kind: "action", label: "Back up now", keywords: "backup save copy data" },
      { id: "action:shortcuts", kind: "action", label: "Keyboard shortcuts", keywords: "keys help hotkeys" },
    );
    // Locking only makes sense for a profile that actually has a password to unlock it again — a
    // locked-but-unprotected profile has no way back in except Switch profile, so this is never
    // offered unless the active profile really is protected.
    if (profiles.find((p) => p.is_active)?.is_password_protected) {
      entries.push({ id: "action:lock", kind: "action", label: "Lock profile", keywords: "password protected security signout" });
    }
    if (inboxCount > 0) {
      entries.push({ id: "action:inbox", kind: "action", label: inboxButtonLabel(inboxCount), keywords: "inbox triage uncategorized duplicates large" });
    }
    for (const a of accounts) entries.push({ id: `account:${a.id}`, kind: "account", label: a.name, hint: accountTypeLabel(a.account_type) });
    for (const b of buckets) entries.push({ id: `goal:${b.id}`, kind: "goal", label: b.name, hint: "Goal" });
    for (const t of transactions.slice(0, 3000)) {
      entries.push({
        id: `txn:${t.id}`,
        kind: "transaction",
        label: t.description,
        hint: `${formatDisplayDate(t.date)} · ${formatAmount(t.amount)}`,
        keywords: t.category ?? undefined,
      });
    }
    return phoneCopy ? entries.filter((e) => e.id !== "action:backup") : entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedNavItems.map((i) => i.id).join(","), privacyPrefs.hidden, inboxCount, accounts, buckets, transactions, profiles, phoneCopy]);

  function runPaletteEntry(entry: PaletteEntry) {
    setPaletteOpen(false);
    const [kind, ...rest] = entry.id.split(":");
    const key = rest.join(":");
    if (kind === "tab") {
      setActiveTab(key as Tab);
    } else if (kind === "account") {
      setActiveTab("accounts");
      setAccountDetailId(Number(key));
    } else if (kind === "goal") {
      setActiveTab("buckets");
    } else if (kind === "txn") {
      const t = transactions.find((x) => x.id === Number(key));
      if (t) {
        setSearchText(t.description);
        setFilterCategory("all");
        setFilterAccountIds("all");
        setFilterFrom("");
        setFilterTo("");
      }
      setActiveTab("ledger");
    } else if (entry.id === "action:add") {
      setNewTransactionOpen(true);
    } else if (entry.id === "action:import") {
      setActiveTab("ledger");
      void handleImport();
    } else if (entry.id === "action:privacy") {
      setPrivacyPrefs((p) => ({ ...p, hidden: !p.hidden }));
    } else if (entry.id === "action:review") {
      const last = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
      void handleOpenMonthReview(last.getFullYear(), last.getMonth() + 1);
    } else if (entry.id === "action:backup") {
      void handleCreateBackupNow();
    } else if (entry.id === "action:shortcuts") {
      setShortcutsOpen(true);
    } else if (entry.id === "action:inbox") {
      openInbox();
    } else if (entry.id === "action:lock") {
      void handleLockProfile();
    }
  }

  const { handleSetBudget, handleSuggestBudgets, handleApplyBudgetSuggestions, handleSetCap, handleSetRollover, handleDeleteBudget } = useBudgetActions({ callTransaction, budgetPeriod, refreshBudgetMonthActuals, budgetYear, budgetMonthNum, setStatus, invoke, budgetMonthLabel });

  const [categoryTransactions, setCategoryTransactions] = useState<{
    category: string;
    items: CategoryTransaction[];
  } | null>(null);

  async function handleCategoryClick(category: string) {
    try {
      const items = await invoke<CategoryTransaction[]>("transactions_for_category", {
        category,
        year: budgetYear,
        month: budgetMonthNum,
      });
      setCategoryTransactions({ category, items });
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  // Reconciling a miscategorized transaction from the drill-down dialog —
  // same command the Transactions tab's own category dropdown uses. Refreshes the
  // dialog's own list too (the corrected transaction no longer belongs to
  // the category being viewed, so it should drop out immediately) as well
  // as everywhere else a category total is shown, same as renaming/
  // deleting a category already does.
  // Shared tail end of both handlers below: everywhere a category total
  // or this dialog's own list is shown needs to catch up after either a
  // single or bulk correction from it.
  async function refreshAfterCategoryDialogEdit() {
    await Promise.all([refresh(), refreshBudgetMonthActuals(budgetYear, budgetMonthNum)]);
    if (categoryTransactions) {
      const items = await invoke<CategoryTransaction[]>("transactions_for_category", {
        category: categoryTransactions.category,
        year: budgetYear,
        month: budgetMonthNum,
      });
      setCategoryTransactions({ category: categoryTransactions.category, items });
    }
  }

  async function handleCorrectCategoryFromDialog(transactionId: number, value: string) {
    if (value === "__new__") {
      const custom = await askNewCategory();
      if (!custom) return;
      value = custom;
    }
    try {
      await callTransaction("correct_category", { id: transactionId, category: value });
      await refreshAfterCategoryDialogEdit();
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkCorrectCategoryFromDialog(transactionIds: number[], value: string): Promise<boolean> {
    if (value === "__new__") {
      const custom = await askNewCategory();
      if (!custom) return false;
      value = custom;
    }
    try {
      await callTransaction("bulk_correct_category", { ids: transactionIds, category: value });
      await refreshAfterCategoryDialogEdit();
      return true;
    } catch (e) {
      setStatus(errorMessage(e));
      return false;
    }
  }

  const { handleCreateRecurring, handleUpdateRecurring, handleDeleteRecurring, handleSetRecurringStatus, handleSaveRecurringDetails, handleAddRecurringCandidate, handleDismissRecurringCandidate, handleIgnoreRecurringPriceChange } = useRecurringActions({ invoke, refreshRecurring, refreshRecurringTotals, setStatus, refreshRecurringCandidates, refreshRecurringMatches });

  const { handleCreateBucket, handleUpdateBucketDetails, handleAddContribution, handleDeleteBucket, handleSaveProjectionAsGoal } = useGoalActions({ invoke, refreshBuckets, checkSinkingFundContributions, setStatus });

  const { handleCreateProfile, handlePickExistingDataFile, handlePickExistingDatabase, handlePickProtectedPackage, handleAddExistingProfile, handleSwitchProfile, handleRenameProfile, handleSetProfileIcon, handleDeleteProfile } = useProfileActions({ onDataFileChanged, setStatus, setChoosingExistingSource, setPendingExistingIsProtected, setPendingExistingRequiresPassword, setPendingExistingDbPath, pendingExistingDbPath, pendingExistingIsProtected, pendingExistingRequiresPassword, profiles, setPendingProtectedSwitch, refreshProfiles });

  const { handleSetApplyToDebtEnabled, handleSetSplitPurchasesEnabled, handleSetEnvelopeCapsEnabled, handleSetRolloverEnabled, handleSetSafeToSpendEnabled, handleSetAutoLinkTransfers, handleSetBudgetExclusionEnabled } = useFeatureToggleActions({ invoke, refreshAppSettings, setStatus, refreshBudgetMonthActuals, budgetYear, budgetMonthNum, setSafeToSpendForecast, refresh });

  const { handleSetStartingBalance, handleSetBalanceOverride, handleUpdateAccountType, handleSetAccountIcon, handleSetAccountHidden, handleDeleteAccount, handleSetAccountDetails, handleSetAccountInterestRate, handleSetAccountExcludedFromDebtPayoff, handleCalculateDebtPayoff, handleSetAccountMember } = useAccountActions({ invoke, refresh, refreshHoldings, setStatus, accounts });

  const { handleSetLivePriceApiKey, handleRefreshLivePrices, handleFetchLiveQuote, handleCreateHolding, handleUpdateHoldingPrice, handleSetAllocationTargets, handleDeleteHolding, handleCreateAsset, handleUpdateAssetValue, handleSetAssetMember, handleDeleteAsset } = useInvestmentActions({ invoke, refreshLivePriceSettings, setStatus, refreshHoldings, refreshAssets, rereadAccounts: transactionData.refreshAfterPending });

  async function handleNewAccount(): Promise<number | null> {
    const result = await askNewAccount();
    if (!result) return null;

    try {
      const id = await invoke<number>("create_account", {
        name: result.name,
        accountType: result.accountType,
        startingBalance: result.startingBalance,
        institution: result.institution,
        mask: result.mask,
        iconKey: result.iconKey,
      });
      if (result.memberId !== null) {
        await invoke("set_account_member", { id, memberId: result.memberId });
      }
      await refresh();
      return id;
    } catch (e) {
      setStatus(errorMessage(e));
      return null;
    }
  }

  async function handleImport() {
    // The account is always asked for: it never defaults to whatever the page is showing, so a file
    // can't be imported into the wrong account by not looking. With no accounts yet, the only choice is a new one.
    const choice = accounts.length === 0 ? "new" : await askImportAccount();
    if (choice === null) return; // cancelled: nothing read, nothing saved
    const accountId = choice === "new" ? await handleNewAccount() : choice;
    if (accountId === null) return; // user cancelled account creation

    const path = await open({
      multiple: false,
      filters: [{ name: "Transactions", extensions: ["csv", "xlsx", "ofx", "qfx", "qif"] }],
    });
    if (!path || Array.isArray(path)) return;

    // Offer the answer this account's last import used, or flipping for a credit card file that is mostly
    // positive (charges shown as positive). Reading ahead is only a hint, so a file it can't read asks plainly.
    const account = accounts.find((a) => a.id === accountId);

    // A CSV whose headers aren't recognised asks which columns are which, before anything is read or saved.
    // If the look-ahead itself fails, the import below reports the problem the way it always did.
    let columnMap: ColumnMap | null = null;
    let columns: { inspection: ColumnInspection; source: ColumnMapSource } | null = null;
    const inspection = await invoke<ColumnInspection>("inspect_import_columns", { path, accountId }).catch(() => null);
    if (inspection && !needsMapping(inspection)) {
      columnMap = inspection.map;
      if (columnMap) columns = { inspection, source: "saved" };
    }
    if (inspection && needsMapping(inspection)) {
      columnMap = await askColumnMap(inspection, account?.name);
      if (!columnMap) return; // cancelled: nothing read, nothing saved
      columns = { inspection, source: "chosen" };
    }

    const counts = await invoke<ImportSignCounts>("count_import_signs", {
      path,
      columnMap,
      columnHeaders: columnMap && columns ? columns.inspection.headers : null,
    }).catch(() => null);
    const invertAmounts = await askConfirmInvert(account?.name, importSignSuggestion(account, counts), inspection ? sampleAmounts(inspection, columnMap) : []);
    if (invertAmounts === null) return; // cancelled: nothing read, nothing saved

    await importReview.begin(path, invertAmounts, accountId, columnMap, columns);
  }

  function openFolderActivity() {
    void folderImports.markActivitySeen();
    void folderImports.refresh();
    setFolderActivityOpen(true);
  }

  /** Opens a folder export's transaction review straight away (Review, or Review again): its account and amount
   * convention come from its export name; unrecognised columns are matched first, as for a picked file. */
  async function openFolderReview(batch: FolderBatch) {
    setFolderActivityOpen(false);
    const account = accounts.find((a) => a.id === batch.account_id);
    let inspection: ColumnInspection;
    try {
      inspection = await invoke<ColumnInspection>("inspect_folder_import_columns", { batchId: batch.id });
    } catch (e) {
      setStatus(errorMessage(e), "error");
      return;
    }
    let columnMap: ColumnMap | null = null;
    let columns: { inspection: ColumnInspection; source: ColumnMapSource } | null = null;
    if (needsMapping(inspection)) {
      columnMap = await askColumnMap(inspection, account?.name);
      if (!columnMap) return; // nothing read, nothing saved; the export stays waiting
      columns = { inspection, source: "chosen" };
    } else if (inspection.map) {
      columnMap = inspection.map;
      columns = { inspection, source: "saved" };
    }
    await importReview.beginFolder(batch.id, batch.invert_amounts, batch.account_id, columnMap, columns);
  }

  /** "Change columns" on the import review: pick other columns for the same file, then read it again. */
  async function handleChangeImportColumns() {
    const inspection = importReview.columnsToChange();
    if (!inspection) return;
    const account = accounts.find((a) => a.id === importReview.pendingImport?.defaultAccountId);
    const map = await askColumnMap(inspection, account?.name, true);
    if (map) await importReview.changeColumns(map);
  }

  /** A category fix just saved a rule for each of these merchants (one for a
   * row's dropdown, possibly several for the bulk "Set category to" bar); if
   * other transactions from them are still sitting in a different category
   * (and weren't categorized by hand), offer to fix those in one click.
   * Purely a convenience — a failure here is never worth surfacing. */

  function openManageCategories() {
    setManageCategoriesOpen(true);
  }

  function openManageFamilyMembers() {
    setManageFamilyMembersOpen(true);
  }

  const { handleCreateFamilyMember, handleRenameFamilyMember, handleDeleteFamilyMember } = useFamilyMemberActions({ invoke, refresh, setStatus });

  const { handleCreateCategory, handleSetCategoryIcon, handleRenameCategory, handleDeleteCategory } = useCategoryActions({
    invoke, refresh, setStatus, refreshBudgetMonthActuals, budgetYear, budgetMonthNum,
    // VS-46: a watch on the category keeps watching it under its new name, in saved layouts too.
    onRenamed: (oldName, newName) => {
      const next = renameCategoryWatch(layoutWidgets, oldName, newName);
      if (next !== layoutWidgets) setLayout(next, renameCategoryWatchWidths(layoutWidgets, cardWidths, oldName, newName), cardDetails);
      void renameCategoryWatchInPresets(oldName, newName, savedDashboard.current!.generation);
    },
  });

  const { handleDownloadSetupTemplate, handleImportSetupData, toggleSetupIncluded, confirmSetupImport } = useSetupImportActions({ invoke, setStatus, setPendingSetupImport, pendingSetupImport, setBusy, refresh, refreshBuckets, refreshHoldings });

  async function handleExportReportsCsv() {
    if (profiles.find((p) => p.is_active)?.is_password_protected && !(await askCsvExportWarning())) return;
    const path = await save({
      defaultPath: `reports-export-${toLocalIsoDate()}.csv`,
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path) return;
    try {
      const exported = await readReportSummary("export", client => client.reportSummary());
      const accountsCsv = toCsv(
        ["Account", "Type", "Balance / Limit", "Current Balance"],
        exported.accounts.map((a) => [a.name, a.account_type, a.starting_balance, a.current_balance]),
        ["text", "text", "decimal", "decimal"],
      );
      const budgetCsv = toCsv(
        ["Category", "Group", "Budgeted", "Actual"],
        exported.report.budget_actuals.map((b) => [b.category, b.budget_group, b.budgeted, b.actual]),
        ["text", "text", "decimal", "decimal"],
      );
      const csv = `Accounts\r\n${accountsCsv}\r\n${exported.report.month_label}'s Budget\r\n${budgetCsv}`;
      await invoke("write_text_file", { path, content: csv });
      setStatus(`Exported reports to ${path}.`, "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  // Only Windows can write the PDF itself (WebView2); elsewhere Reports keeps its one system print window.
  const handleSaveReportPdf = /Windows/i.test(navigator.userAgent) ? createReportPdfSaver({ call: (command, args) => invoke(command, args), onStatus: setStatus }) : undefined;

  const handleExportTransactionsCsv = createTransactionExporter({ rows: sortedTransactions, isProtected: profiles.some(p => p.is_active && p.is_password_protected), confirmPlaintext: askCsvExportWarning, call: callTransaction, onStatus: setStatus });

  // No dedicated bulk backend command — `add_tag` is already a cheap
  // single-row insert, so a client-side loop plus one shared `refresh()`
  // at the end (same shape as `handleBulkMemberChange`/
  // `handleBulkCategoryChange`) is simpler than adding a new command for
  // what's still, in total, a handful of rows.

  // Rows imported the wrong way round (a card export with charges as positive, imported with "Keep as-is").

  const dashboardSupplementalReady = [
    "list_assets", "list_holdings", "portfolio_history", "list_allocation_targets",
    "list_buckets", "list_recurring", "recurring_totals",
  ].every(command => applicationCalls.loaded.has(command));

  function retryRelatedReads() {
    const retries: Record<string, () => Promise<unknown>> = {
      list_assets: refreshAssets,
      list_holdings: refreshHoldings,
      portfolio_history: refreshHoldings,
      list_allocation_targets: refreshHoldings,
      list_buckets: refreshBuckets,
      list_recurring: refreshRecurring,
      recurring_totals: refreshRecurringTotals,
      recurring_matches: refreshRecurringMatches,
      list_recurring_candidates: refreshRecurringCandidates,
      list_profiles: refreshProfiles,
      list_backups: refreshBackups,
      get_backup_copy_dir: refreshBackups,
      get_data_file_location: refreshDataFileLocation,
      get_app_settings: refreshAppSettings,
      get_background_settings: async () => setBackgroundSettings(await invokeProfile("get_background_settings")),
      get_live_price_settings: refreshLivePriceSettings,
    };
    // Several related failures can share one refresh function; retry it once.
    const requests = new Set(Object.keys(applicationCalls.errors).map(command => retries[command]).filter(Boolean));
    void Promise.all([...requests].map(retry => retry())).catch(() => {});
  }

  return (
    <div className={sidebarExpanded ? "app-shell sidebar-expanded" : "app-shell"}>
      {showWelcome && (
        <WelcomeDialog onExploreHelp={handleExploreHelpFromWelcome} onGetStarted={dismissWelcome} />
      )}
      {!showWelcome && whatsNewVersion && (
        <WhatsNewDialog version={whatsNewVersion} notes={CHANGELOG[whatsNewVersion]} onClose={dismissWhatsNew} />
      )}
      <aside className="sidebar" id="app-sidebar" ref={sidebarRef} onBlur={handleSidebarBlur}>
        {/* Only this part scrolls, so the controls below never cover a tab. */}
        <div className="sidebar-scroll">
          <button
            type="button"
            className="sidebar-expand"
            data-sidebar-expand
            aria-expanded={sidebarExpanded}
            aria-controls="app-sidebar"
            aria-label={sidebarToggleName(sidebarExpanded)}
            title={sidebarToggleName(sidebarExpanded)}
            onClick={() => setSidebarExpanded((v) => !v)}
          >
            <span aria-hidden="true">☰</span>
          </button>
          <div className="brand">
            <img className="brand-mark" src={vaultSpendIcon} alt="" />
            <span className="brand-word">Vault Spend</span>
          </div>
          <ProfileSwitcher
            profiles={profiles}
            onSwitchProfile={handleSwitchProfile}
            onManageProfiles={() => {
              setSettingsJump({ group: "profiles", nonce: Date.now() });
              setActiveTab("settings");
              setSidebarExpanded(false);
            }}
            onLock={profiles.find((p) => p.is_active)?.is_password_protected ? handleLockProfile : undefined}
            onLogOut={manualLogOut.start}
          />
          <SidebarNav
            items={orderedNavItems}
            iconOnly={sidebarIconOnly}
            activeTab={activeTab}
            dragNavTab={dragNavTab}
            onSelect={(tab) => {
              // The sidebar's Accounts always shows every account, even when the idle-only list is already open.
              if (tab === "accounts") setAccountsIdleOnly(false);
              setDashboardReturn(null);
              setActiveTab(tab);
              setSidebarExpanded(false);
            }}
            onDragStartItem={setDragNavTab}
            onDragEndItem={() => setDragNavTab(null)}
            onDropItem={handleNavDrop}
            onMoveItem={moveNavItem}
          />
        </div>
        <div className="sidebar-foot">
          <SidebarControls
            privacyHidden={privacyPrefs.hidden}
            onTogglePrivacy={() => setPrivacyPrefs((p) => ({ ...p, hidden: !p.hidden }))}
            theme={theme}
            onSetTheme={setTheme}
          />
          {appVersion && <p className="sidebar-version">v{appVersion}</p>}
        </div>
      </aside>

      <div className="main" ref={mainScrollRef}>
        <div className={activeTab === "ledger" ? "page page-ledger" : activeTab === "settings" ? "page page-settings" : "page"} role="main">

          {!isPhone() && <UpdateBanner />}
          {isPhone() && <ViewOnlyNotice />}
          {isPhone() && <AutoSync tab={activeTab} />}
          {/* Body level, like the dialogs: `position: fixed` inside `.page` is laid out
          against the whole page under the Transparent style's backdrop-filter. */}
          {createPortal(
            <div className="toast-stack">
              {profiles.find((p) => p.is_active)?.is_password_protected && (
                <PasswordNudge
                  onChangePassword={() => {
                    setSettingsJump({ group: "profiles", nonce: Date.now() });
                    setActiveTab("settings");
                  }}
                />
              )}
              {status && <StatusBanner text={status.text} kind={status.kind} onDismiss={() => setStatusState(null)} />}
              {undoToast && (
                <StatusBanner
                  text={undoToast.text}
                  kind="info"
                  action={{ label: "Undo", onClick: handleUndoBulkDelete }}
                  onDismiss={() => setUndoToast(null)}
                />
              )}
              {dismissUndoToast && (
                <StatusBanner
                  text={dismissUndoToast.text}
                  kind="info"
                  action={{ label: "Undo", onClick: handleUndoDismissTransferCandidates }}
                  onDismiss={() => setDismissUndoToast(null)}
                />
              )}
              {categoryUndo && (
                <StatusBanner
                  text={categoryUndo.text}
                  kind="info"
                  action={{ label: "Undo", onClick: handleUndoCategory }}
                  onDismiss={() => setCategoryUndo(null)}
                />
              )}
              {similarToast && (
                <StatusBanner
                  text={similarToast.text}
                  kind="info"
                  action={{ label: `Apply to ${similarToast.count}`, onClick: handleApplyToSimilar }}
                  onDismiss={() => setSimilarToast(null)}
                />
              )}
            </div>,
            document.body,
          )}

          {relatedErrors.length > 0 && (
            <FinancialReadState label="Related profile data" initial={false} loading={false}
              error={relatedErrors.map(error => error.message).join(" ")}
              onRetry={retryRelatedReads} />
          )}
          {dataLoaded && <TransactionReadState initial={false} loading={transactionData.loading} error={transactionData.error?.message ?? null} onRetry={() => void refresh().catch(() => {})} />}
          {!dataLoaded && activeTab !== "settings" && activeTab !== "help" ? (
            transactionData.error ? <TransactionReadState initial loading={false} error={transactionData.error.message} onRetry={() => void refresh().catch(() => {})} /> : <DataLoading />
          ) : (
          <>
          {dashboardReturn && activeTab === tabForPage(dashboardReturn.page) && (
            <BackToDashboardBar
              onBack={() => {
                setDashboardReturn(null);
                setDashboardPreset(undefined);
                setActiveTab("dashboard");
              }}
            />
          )}
          {(activeTab === "dashboard" || activeTab === "accounts") && (
            <FinancialReadState label={activeTab === "dashboard" ? "Dashboard totals" : "Account trends"}
              initial={!dashboardSnapshot}
              loading={(dashboardRead.state?.loading ?? !dashboardSnapshot) || !dashboardSupplementalReady}
              error={dashboardRead.state?.error?.message ?? null}
              onRetry={() => void refreshDashboard().catch(() => {})} />
          )}
          {activeTab === "dashboard" && dashboardSnapshot && dashboardSupplementalReady && (
            <Suspense fallback={null}>
              <DashboardView
                onOpenHelp={openHelpFor}
                accounts={accounts}
                netWorthHistory={netWorthHistory}
                accountContributionDeltas={accountContributionDeltas}
                spendingThisMonth={spendingThisMonth}
                report={report}
                recurring={recurring}
                recurringMatches={recurringMatches}
                recurringTotals={recurringTotals}
                monthReviewOffer={monthReviewOffer}
                onOpenMonthReview={handleOpenMonthReview}
                transactions={transactions}
                budgetAlerts={dashboardBudgetAlerts}
                insights={dashboardInsights}
                avgMonthlySpend={avgMonthlySpend}
                enoughHistory={dashboardSnapshot?.enoughHistory ?? true}
                assetsTotal={sumMoney(assets.map((a) => a.value))}
                assets={assets}
                holdings={holdings}
                familyMembers={familyMembers}
                buckets={buckets}
                categories={usedCategories}
                categoryIconMap={categoryIconMap}
                cashFlowCards={savedChoices === "loading" ? undefined : cashFlowCards}
                investmentCards={savedChoices === "loading" ? undefined : investmentCards}
                household={householdMonth}
                reportsPreset={reportSelections.reportsPreset}
                reportSnapshot={dashboardReportSnapshot}
                reportSnapshotLoading={dashboardReportLoading}
                comparisons={dashboardComparisons}
                reportSnapshotFailed={dashboardReportFailed}
                comparisonsFailed={comparisonsFailed}
                comparisonsConfigured={dashboardComparisonsConfigured}
                onOpenReport={(target) => {
                  setPageStartTab((cur) => startTabsFor(target, cur));
                  if (resetsBudgetMonth(target.page)) {
                    const today = new Date();
                    setBudgetYear(today.getFullYear());
                    setBudgetMonthNum(today.getMonth() + 1);
                  }
                  setDashboardPreset(target.preset);
                  setDashboardReturn({ page: target.page, account: target.account });
                  setActiveTab(tabForPage(target.page));
                }}
                layoutWidgets={layoutWidgets}
                cardWidths={cardWidths}
                cardDetails={cardDetails}
                onSetLayoutWidgets={setLayoutWidgets}
                onSetLayout={setLayout}
                onOpenAddWidget={() => setAddWidgetModalOpen(true)}
                onOpenTransactions={() => setActiveTab("ledger")}
                onOpenRecurring={() => setActiveTab("recurring")}
                onOpenBudget={() => setActiveTab("budget")}
                onOpenAccounts={() => setActiveTab("accounts")}
                onOpenIdleAccounts={() => {
                  setAccountsIdleOnly(true);
                  setActiveTab("accounts");
                }}
                onOpenBuckets={() => setActiveTab("buckets")}
                onOpenUncategorized={() => {
                  setFilterCategory(UNCATEGORIZED_FILTER);
                  setActiveTab("ledger");
                }}
                onOpenLedgerFiltered={openLedgerFiltered}
                tags={transactionData.snapshot ? allTags : undefined}
                savedFilters={savedFilters}
                savedFiltersLoaded={savedFiltersLoaded}
                watchCategoryHistory={watchCategoryHistory}
                onOpenWatch={(target) => {
                  const values = watchLedgerFilter(target, savedFilters, new Date());
                  if (!values) return;
                  setSearchText(values.searchText);
                  setFilterCategory(values.filterCategory);
                  setFilterAccountIds(values.filterAccountIds === "all" ? "all" : new Set(values.filterAccountIds));
                  setFilterMemberIds(values.filterMemberIds === "all" ? "all" : new Set(values.filterMemberIds));
                  setFilterFrom(values.filterFrom);
                  setFilterTo(values.filterTo);
                  setFilterTag(values.filterTag);
                  setOnlyWithReceipts(false);
                  setSelectedIds(new Set());
                  setActiveTab("ledger");
                }}
                safeToSpendForecast={safeToSpendForecast}
                safeToSpendEnabled={appSettingsLoaded && appSettings.safe_to_spend_enabled}
                onAddTransaction={() => setNewTransactionOpen(true)}
                onAddAccount={handleNewAccount}
              />
            </Suspense>
          )}

          {activeTab === "ledger" && (
            <div className="page-top">
              <div>
                <div className="view-title-row">
                  <h1 className="view-title">Transactions</h1>
                  <HelpLink tab="ledger" onOpen={openHelpFor} />
                </div>
                <p className="view-sub" data-ledger-subtitle>
                  {transactions.length} transaction{transactions.length === 1 ? "" : "s"} across {accounts.length} account
                  {accounts.length === 1 ? "" : "s"}.
                  {/* The counts the old tiles showed, kept here. */}
                  {stats && (stats.auto_categorized > 0 || stats.user_confirmed > 0)
                    ? ` ${stats.auto_categorized} sorted automatically, ${stats.user_confirmed} by you.`
                    : null}
                </p>
              </div>
              <div className="page-actions">
                {!transactionsNarrow && inboxCount > 0 && (
                  <button type="button" className="modal-secondary" onClick={openInbox} data-inbox-open>
                    {inboxButtonLabel(inboxCount)}
                  </button>
                )}
                <TransactionsPageActions
                  narrow={transactionsNarrow}
                  layoutWidgets={layoutWidgets}
                  onPinWidget={(id) => addWidgetToDashboard(id, true)}
                  reviewMenu={
                    <TransactionsReviewMenu
                      items={[
                        { id: "inbox", label: "Review transactions", count: inboxCount, onSelect: openInbox, attrs: { "data-inbox-open": "" } },
                        {
                          id: "needs-category",
                          label: "Needs a category",
                          activeLabel: "Show all transactions",
                          count: stats?.uncategorized ?? 0,
                          active: filterCategory === UNCATEGORIZED_FILTER,
                          onSelect: () => setFilterCategory((c) => (c === UNCATEGORIZED_FILTER ? "all" : UNCATEGORIZED_FILTER)),
                          attrs: { "data-needs-category": "" },
                        },
                        { id: "transfers", label: "Possible transfers", count: transferCandidatePairs.length, onSelect: () => setTransferReviewOpen(true) },
                        { id: "auto-linked", label: "Auto-linked transfers", count: autoLinkedPairs.length, onSelect: () => setAutoLinkReviewOpen(true), attrs: { "data-autolink-review": "" } },
                        ...(folderImports.configured
                          ? [{
                              id: "folder-activity",
                              label: "Folder activity",
                              count: folderImports.pendingCount,
                              disabled: busy || importReview.pendingImport !== null || !dataLoaded,
                              onSelect: openFolderActivity,
                              attrs: { "data-folder-activity-open": "" },
                            }]
                          : []),
                      ]}
                    />
                  }
                  busy={busy}
                  importReview={importReview}
                  folderActivity={folderImports.configured ? { pendingCount: folderImports.pendingCount, onOpen: openFolderActivity } : null}
                  openAccountMoveHistory={() => setMoveHistoryRequest((n) => n + 1)}
                  dataLoaded={dataLoaded}
                  handleImport={handleImport}
                  setNewTransactionOpen={setNewTransactionOpen}
                  moreMenuRef={moreMenuRef}
                  setMoreMenuOpen={setMoreMenuOpen}
                  moreMenuOpen={moreMenuOpen}
                  moreMenuShouldRender={moreMenuShouldRender}
                  moreMenuClosing={moreMenuClosing}
                  openManageCategories={openManageCategories}
                  openManageFamilyMembers={openManageFamilyMembers}
                  handleRecategorize={handleRecategorize}
                  handleExportTransactionsCsv={handleExportTransactionsCsv}
                />
              </div>
            </div>
          )}

          {activeTab === "ledger" && reportDrill && (
            <ReportReturnBar
              category={drillLedgerFilter(reportDrill).category}
              from={reportDrill.from}
              to={reportDrill.to}
              showing={drillStillShown(reportDrill, { searchText, filterCategory, filterAccountIds, filterMemberIds, filterFrom, filterTo, filterTag })}
              onBack={() => {
                setReportRestore(reportDrill);
                setReportDrill(null);
                setActiveTab("reports");
              }}
            />
          )}

          {activeTab === "ledger" && !importReview.pendingImport && folderImports.pendingCount === 0 && folderImports.skippedSinceSeen > 0 && (
            <div className="folder-import-notice" role="status" data-folder-skipped-notice>
              <span>
                {folderImports.skippedSinceSeen === 1 ? "A file in your folder wasn't queued." : `${folderImports.skippedSinceSeen} files in your folder weren't queued.`}
              </span>
              <button type="button" className="modal-secondary" onClick={openFolderActivity} data-folder-notice-activity>
                See why
              </button>
            </div>
          )}

          {/* Pop-ups over whichever tab started them, so they are in front of the person wherever
              they had scrolled (the setup-data one is started from Settings). */}
          <ImportReviewDialog review={importReview} accounts={accounts} categoryOptions={categoryOptions} busy={busy} onChangeColumns={handleChangeImportColumns} />
          {folderActivityOpen && (
            <FolderActivityDialog
              state={folderImports}
              busy={busy}
              onReview={(batch) => void openFolderReview(batch)}
              onManage={() => {
                setFolderActivityOpen(false);
                setSettingsJump({ group: "data", nonce: Date.now() });
                setActiveTab("settings");
              }}
              onClose={() => setFolderActivityOpen(false)}
            />
          )}
          {pendingSetupImport && (
            <SetupImportReviewDialog
              pending={pendingSetupImport}
              busy={busy}
              onToggle={toggleSetupIncluded}
              onCancel={() => setPendingSetupImport(null)}
              onConfirm={confirmSetupImport}
            />
          )}

          {activeTab === "ledger" && reviewIds && reviewIds.size > 0 && (
            <RecategorizedReviewPanel
              reviewIds={reviewIds}
              transactions={transactions}
              handleCategoryChange={handleCategoryChange}
              categoryOptions={categoryOptions}
              setReviewIds={setReviewIds}
            />
          )}

          {activeTab === "ledger" && stats && !transactionsNarrow && (
            <TransactionsNeedsCategory
              count={stats.uncategorized}
              active={filterCategory === UNCATEGORIZED_FILTER}
              onToggle={() => setFilterCategory((c) => (c === UNCATEGORIZED_FILTER ? "all" : UNCATEGORIZED_FILTER))}
            />
          )}

          {activeTab === "ledger" && (
            <TransactionFilterBar
              narrow={transactionsNarrow}
              searchText={searchText}
              setSearchText={setSearchText}
              categoryFilterOptions={categoryFilterOptions}
              filterCategory={filterCategory}
              setFilterCategory={setFilterCategory}
              accounts={accounts}
              filterAccountIds={filterAccountIds}
              setFilterAccountIds={setFilterAccountIds}
              familyMembers={familyMembers}
              filterMemberIds={filterMemberIds}
              setFilterMemberIds={setFilterMemberIds}
              filterFrom={filterFrom}
              setFilterFrom={setFilterFrom}
              filterTo={filterTo}
              setFilterTo={setFilterTo}
              filterTag={filterTag}
              allTags={allTags}
              setFilterTag={setFilterTag}
              onlyWithReceipts={onlyWithReceipts}
              setOnlyWithReceipts={isPhone() ? undefined : setOnlyWithReceipts}
            />
          )}

          {activeTab === "ledger" && (
            <TransactionSavedFilters
              narrow={transactionsNarrow}
              savedFilters={savedFilters}
              applySavedFilter={applySavedFilter}
              deleteSavedFilter={deleteSavedFilter}
              savingFilter={savingFilter}
              saveCurrentFilter={saveCurrentFilter}
              newFilterName={newFilterName}
              setNewFilterName={setNewFilterName}
              setSavingFilter={setSavingFilter}
              transferCandidatePairs={transferCandidatePairs}
              setTransferReviewOpen={setTransferReviewOpen}
              autoLinkedPairs={autoLinkedPairs}
              setAutoLinkReviewOpen={setAutoLinkReviewOpen}
            />
          )}

          {activeTab === "ledger" && selectedIds.size > 0 && selectAllMessage && (
            <p className="select-all-note" role="status" data-select-all-note>
              {selectAllMessage}
            </p>
          )}
          {activeTab === "ledger" && selectedIds.size > 0 && moveSelectionOffer !== null && (
            <p className="select-all-note">
              <button type="button" className="modal-secondary" data-select-all-to-move onClick={selectAllMatchingForMove}>
                Select all {moveSelectionOffer.toLocaleString("en-US")} to move
              </button>
            </p>
          )}
          {activeTab === "ledger" && <TransactionMoveHistory call={transactionData.call} sessionKey={`${transactionData.snapshot?.context.generation}:${transactionData.snapshot?.context.sessionRevision}`} openRequest={moveHistoryRequest} />}
          {activeTab === "ledger" && selectedIds.size > 0 && (
            <TransactionBulkActionsBar
              selectedIds={selectedIds}
              handleBulkCategoryChange={handleBulkCategoryChange}
              categoryOptions={categoryOptions}
              moveDestinations={transactionMove.destinations}
              onMoveToAccount={(accountId) => transactionMove.open(Array.from(selectedIds), Number(accountId), { clearSelection: true })}
              handleAddSelectedToRecurring={handleAddSelectedToRecurring}
              familyMembers={familyMembers}
              handleBulkMemberChange={handleBulkMemberChange}
              allTags={allTags}
              bulkTagText={bulkTagText}
              setBulkTagText={setBulkTagText}
              handleBulkAddTag={handleBulkAddTag}
              confirmingBulkDelete={confirmingBulkDelete}
              setConfirmingBulkDelete={setConfirmingBulkDelete}
              handleBulkDelete={handleBulkDelete}
              confirmingBulkFlip={confirmingBulkFlip}
              selectedAccountNames={selectedAccountNames}
              setConfirmingBulkFlip={setConfirmingBulkFlip}
              handleBulkFlipSigns={handleBulkFlipSigns}
              selectedPairForLink={selectedPairForLink}
              handleLinkSelectedAsTransfer={handleLinkSelectedAsTransfer}
              setSelectedIds={setSelectedIds}
              budgetExclusionEnabled={appSettings.budget_exclusion_enabled}
              handleBulkSetExcludedFromBudget={handleBulkSetExcludedFromBudget}
            />
          )}

          {activeTab === "ledger" && (
            <>
              {transactionsNarrow && (
                <div className="ledger-sort-by">
                  <label className="labeled-field">
                    <span className="labeled-field-label">Sort by</span>
                    <MenuSelect
                      ariaLabel="Sort by"
                      value={sortColumn}
                      onChange={(v) => setSortColumn(v as TransactionSortColumn)}
                      options={[
                        { value: "date", label: "Date" },
                        { value: "description", label: "Description" },
                        { value: "amount", label: "Amount" },
                        { value: "account", label: "Account" },
                        { value: "category", label: "Category" },
                        { value: "source", label: "Category set by" },
                      ]}
                    />
                  </label>
                  <button
                    type="button"
                    className="modal-secondary"
                    onClick={() => setSortDirection((d) => (d === "asc" ? "desc" : "asc"))}
                    aria-label={`Sort direction: ${sortDirection === "asc" ? "ascending" : "descending"}`}
                  >
                    {sortDirection === "asc" ? "▲ Ascending" : "▼ Descending"}
                  </button>
                </div>
              )}
              <TransactionsTable
              setTransactionsScrollEl={setTransactionsScrollEl}
              transactionDensity={transactionDensity}
              transactionsNarrow={transactionsNarrow}
              showMemberCol={showMemberCol}
              appSettings={appSettings}
              selectAllBatch={selectAllBatch}
              selectedIds={selectedIds}
              toggleSelectAll={toggleSelectAll}
              sortColumn={sortColumn}
              sortDirection={sortDirection}
              toggleSort={toggleSort}
              pagedTransactions={pagedTransactions}
              inLegByOutId={inLegByOutId}
              highlightedPaymentRow={highlightedPaymentRow}
              toggleSelectedMany={toggleSelectedMany}
              handleUnlinkTransfer={handleUnlinkTransfer}
              setNotesDialogFor={setNotesDialogFor}
              setReceiptsFor={setReceiptsFor}
              receiptIds={receipts.ids}
              detailsOpenId={detailsOpenId}
              setDetailsOpenId={setDetailsOpenId}
              accounts={accounts}
              handleAccountChangeForTransaction={async (id, accountId) => transactionMove.open([id], Number(accountId), { clearSelection: false })}
              familyMembers={familyMembers}
              handleMemberChangeForTransaction={handleMemberChangeForTransaction}
              handleSetExcludedFromBudget={handleSetExcludedFromBudget}
              categoryOptions={categoryOptions}
              handleCategoryChange={handleCategoryChange}
              toggleSplitEditor={toggleSplitEditor}
              editingPrincipalId={editingPrincipalId}
              principalDraft={principalDraft}
              setPrincipalDraft={setPrincipalDraft}
              handleSetPrincipalAmount={handleSetPrincipalAmount}
              setEditingPrincipalId={setEditingPrincipalId}
              handleResetPrincipalAmount={handleResetPrincipalAmount}
              startEditingPrincipal={startEditingPrincipal}
              handleUnapplyDebtPayment={handleUnapplyDebtPayment}
              applyingDebtId={applyingDebtId}
              applyDebtForm={applyDebtForm}
              setApplyDebtForm={setApplyDebtForm}
              debtAccounts={debtAccounts}
              handleApplyDebtPayment={handleApplyDebtPayment}
              setApplyingDebtId={setApplyingDebtId}
              startApplyingDebtPayment={startApplyingDebtPayment}
              toggleSelected={toggleSelected}
              editingDate={editingDate}
              setEditingDate={setEditingDate}
              commitDateEdit={commitDateEdit}
              categoryIconMap={categoryIconMap}
              editingDescription={editingDescription}
              setEditingDescription={setEditingDescription}
              commitDescriptionEdit={commitDescriptionEdit}
              anomalyFlagsByTransaction={anomalyFlagsByTransaction}
              handleRemoveTag={handleRemoveTag}
              allTags={allTags}
              newTagText={newTagText}
              setNewTagText={setNewTagText}
              handleAddTag={handleAddTag}
              taggingId={taggingId}
              setTaggingId={setTaggingId}
              editingAmount={editingAmount}
              setEditingAmount={setEditingAmount}
              commitAmountEdit={commitAmountEdit}
              confirmingDeleteId={confirmingDeleteId}
              setConfirmingDeleteId={setConfirmingDeleteId}
              handleDeleteTransaction={handleDeleteTransaction}
              transactionColumnCount={transactionColumnCount}
              expandedSplitId={expandedSplitId}
              splitLines={splitLines}
              updateSplitLine={updateSplitLine}
              removeSplitLine={removeSplitLine}
              addSplitLine={addSplitLine}
              splitRemaining={splitRemaining}
              saveSplits={saveSplits}
              clearSplits={clearSplits}
              setExpandedSplitId={setExpandedSplitId}
              filteredTransactions={filteredTransactions}
              transactions={transactions}
              emptyAction={transactions.length === 0
                ? accounts.length === 0
                  ? { label: "Add an account", onClick: handleNewAccount, disabled: busy }
                  : { label: "Import transactions", onClick: handleImport, disabled: busy || importReview.pendingImport !== null }
                : { label: "Clear filters", onClick: () => openLedgerFiltered({ category: "all", accountIds: [], from: "", to: "" }) }}
            />
            </>
          )}

          {activeTab === "ledger" && filteredTransactions.length > 0 && (
            <div className="ledger-pagination">
              <label className="ledger-page-size">
                Show
                <MenuSelect
                  ariaLabel="Rows at a time"
                  value={String(pageSize)}
                  onChange={(v) => setPageSize(Number(v))}
                  options={LEDGER_STEPS.map((step) => ({ value: String(step), label: String(step) }))}
                />
                at a time
              </label>
              <span className="ledger-page-count" aria-live="polite" data-ledger-shown>
                {transactionsShownLabel(shownTransactions.shown, shownTransactions.total)}
              </span>
              {showMoreLabel(shownCount, displayTransactions.length, pageSize) && (
                <button type="button" className="modal-secondary" onClick={() => setShownCount((count) => count + pageSize)} data-ledger-show-more>
                  {showMoreLabel(shownCount, displayTransactions.length, pageSize)}
                </button>
              )}
            </div>
          )}

          {activeTab === "buckets" && (
            <FinancialReadState label="Goal planning totals" initial={!planningSnapshot}
              loading={planningRead.state?.loading ?? !planningSnapshot}
              error={planningRead.state?.error?.message ?? null}
              onRetry={() => void loadPlanning(dashboardKey, client => client.reportSummary()).catch(() => {})} />
          )}
          {activeTab === "buckets" && planningSnapshot && applicationCalls.loaded.has("list_buckets") && (
            <Suspense fallback={null}>
              <BucketsView
                onOpenHelp={openHelpFor}
                avgMonthlySpend={avgMonthlySpend}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
                buckets={buckets}
                accounts={accounts}
                familyMembers={familyMembers}
                onCreateBucket={handleCreateBucket}
                onUpdateBucketDetails={handleUpdateBucketDetails}
                onAddContribution={handleAddContribution}
                onDeleteBucket={handleDeleteBucket}
              />
            </Suspense>
          )}

          {activeTab === "budget" && (
            <Suspense fallback={null}>
              <BudgetView
                onOpenHelp={openHelpFor}
                readReady={budgetSnapshot !== null}
                readLoading={budgetRead.state?.key === budgetMonthKey ? budgetRead.state.loading : !budgetSnapshot}
                readError={budgetRead.state?.key === budgetMonthKey ? budgetRead.state.error?.message ?? null : null}
                onRetryRead={() => void refreshBudgetMonthActuals(budgetYear, budgetMonthNum).catch(() => {})}
                categories={usedCategories}
                budgetActuals={budgetMonthActuals}
                budgetTotals={budgetTotals}
                budgetAlerts={budgetAlerts}
                monthLabel={budgetMonthLabel}
                year={budgetYear}
                month={budgetMonthNum}
                onPrevMonth={handlePrevBudgetMonth}
                onNextMonth={handleNextBudgetMonth}
                onSetBudget={handleSetBudget}
                onSetCap={handleSetCap}
                onSetRollover={handleSetRollover}
                envelopeCapsEnabled={appSettings.envelope_caps_enabled}
                rolloverEnabled={appSettings.rollover_enabled}
                onDeleteBudget={handleDeleteBudget}
                onCategoryClick={handleCategoryClick}
                onFetchTrend={handleFetchBudgetTrend}
                onSuggest={handleSuggestBudgets}
                onApplySuggestions={handleApplyBudgetSuggestions}
                onOpenMonthReview={() => void handleOpenMonthReview(budgetYear, budgetMonthNum)}
                amountsHidden={amountsHidden}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
              />
            </Suspense>
          )}

          {activeTab === "household" && <FinancialReadState label="Household budget totals" initial={!budgetSnapshot} loading={budgetRead.state?.key === budgetMonthKey ? budgetRead.state.loading : !budgetSnapshot} error={budgetRead.state?.key === budgetMonthKey ? budgetRead.state.error?.message ?? null : null} onRetry={() => void refreshBudgetMonthActuals(budgetYear, budgetMonthNum).catch(() => {})} />}
          {activeTab === "household" && (
            <Suspense fallback={null}>
              <HouseholdView
                onOpenHelp={openHelpFor}
                transactions={transactions}
                accounts={accounts}
                assets={assets}
                familyMembers={familyMembers}
                memberBudgetActuals={memberBudgetActuals}
                budgetReadReady={!!budgetSnapshot}
                monthLabel={budgetMonthLabel}
                year={budgetYear}
                month={budgetMonthNum}
                onPrevMonth={handlePrevBudgetMonth}
                onNextMonth={handleNextBudgetMonth}
                onManageMembers={openManageFamilyMembers}
                onRenameMember={handleRenameFamilyMember}
                onRemoveMember={handleDeleteFamilyMember}
                onSetYear={setBudgetYear}
                onSetMonth={setBudgetMonthNum}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
              />
            </Suspense>
          )}

          {categoryTransactions && (
            <CategoryTransactionsDialog
              category={categoryTransactions.category}
              monthLabel={budgetMonthLabel}
              transactions={categoryTransactions.items}
              categoryOptions={categoryOptions}
              onCorrectCategory={handleCorrectCategoryFromDialog}
              onBulkCorrectCategory={handleBulkCorrectCategoryFromDialog}
              onClose={() => setCategoryTransactions(null)}
            />
          )}

          {activeTab === "recurring" && (
            <Suspense fallback={null}>
              <RecurringView
                initialView={recurringInitialView(dashboardReturn, pageStartTab.recurring)}
                onOpenHelp={openHelpFor}
                recurring={recurring}
                matches={recurringMatches}
                totals={recurringTotals}
                candidates={recurringCandidates}
                accounts={accounts}
                familyMembers={familyMembers}
                categoryIconMap={categoryIconMap}
                onCreate={handleCreateRecurring}
                onUpdate={handleUpdateRecurring}
                onDelete={handleDeleteRecurring}
                onSetStatus={handleSetRecurringStatus}
                onSaveDetails={handleSaveRecurringDetails}
                onAddCandidate={handleAddRecurringCandidate}
                onDismissCandidate={handleDismissRecurringCandidate}
                onIgnorePriceChange={handleIgnoreRecurringPriceChange}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
              />
            </Suspense>
          )}

          {activeTab === "investments" && (
            <Suspense fallback={null}>
              <InvestmentsView
                initialTab={pageStartTab.investments}
                focusAccount={investmentFocusAccount(dashboardReturn)}
                onOpenHelp={openHelpFor}
                onOpenAccounts={() => setActiveTab("accounts")}
                holdings={holdings}
                accounts={accounts}
                onCreate={handleCreateHolding}
                onImportSaved={async (count, account) => {
                  try {
                    await refresh();
                    await refreshHoldings();
                    setStatus(`Added ${holdingCount(count)} to ${account}.`, "success");
                  } catch (e) {
                    setStatus(`Holdings were saved. Could not refresh totals: ${errorMessage(e)}`);
                  }
                }}
                onUpdatePrice={handleUpdateHoldingPrice}
                onDelete={handleDeleteHolding}
                livePricesEnabled={livePriceSettings?.enabled ?? false}
                onFetchQuote={handleFetchLiveQuote}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
                portfolioHistory={portfolioHistory}
                allocationTargets={allocationTargets}
                goalProjection={reportSelections.goalProjection}
                onSetGoalProjection={(change) => changeReportSelections((s) => ({ ...s, goalProjection: { ...s.goalProjection, ...change } }))}
                onSetAllocationTargets={handleSetAllocationTargets}
                onSaveProjectionAsGoal={handleSaveProjectionAsGoal}
                onOpenAccountDetail={(id) => {
                  setAccountDetailId(id);
                  setDetailReturnTab("investments");
                  setActiveTab("accounts");
                }}
              />
            </Suspense>
          )}

          {activeTab === "help" && (
            <Suspense fallback={null}>
              <HelpView focusTab={helpFocus} />
            </Suspense>
          )}

          {activeTab === "cashflow" && (
            <Suspense fallback={null}>
              <CashFlowView
                initialTab={pageStartTab.cashflow}
                onOpenHelp={openHelpFor}
                onOpenTransactionSetup={transactions.length === 0 ? () => setActiveTab("ledger") : undefined}
                cashFlow={cashFlow}
                range={cashFlowRange}
                onSetRange={(months) => setReportSelection({ cashFlowRange: months })}
                compareLastYear={compareLastYear}
                onToggleCompareLastYear={() => setReportSelection({ compareLastYear: !compareLastYear })}
                yoyCashFlow={yoyCashFlow}
                onMonthClick={handleMonthClick}
                topCategoriesData={topCategoriesData}
                topCategoriesMonth={topCategoriesMonth}
                onSetTopCategoriesMonth={(year, month) => {
                  // Picking the month already shown reads nothing new, so its figures stay.
                  if (year !== topCategoriesMonth.year || month !== topCategoriesMonth.month) monthRead.clear();
                  setReportSelection({ topMerchantsMonth: savedTopMerchantsMonth(year, month, new Date()) });
                }}
                previousMonthCategorySpending={previousMonthCategorySpending}
                forecastData={forecastData}
                forecastDays={forecastDays}
                onSetForecastDays={(days) => setReportSelection({ forecastDays: days })}
                debt={reportSelections.debt}
                onSetDebt={(change) =>
                  changeReportSelections((s) => ({ ...s, debt: { ...s.debt, ...change, minimums: { ...s.debt.minimums, ...change.minimums } } }))
                }
                accounts={accounts}
                onSetAccountInterestRate={handleSetAccountInterestRate}
                onCalculateDebtPayoff={handleCalculateDebtPayoff}
                onSetAccountExcludedFromDebtPayoff={handleSetAccountExcludedFromDebtPayoff}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
              />
            </Suspense>
          )}

          {monthDetail && <MonthExpenseDetailDialog detail={monthDetail} onClose={() => setMonthDetail(null)} />}

          {activeTab === "accounts" && accountDetail && (
            <AccountDetailView
              key={accountDetail.id}
              account={accountDetail}
              onBack={() => {
                if (detailReturnTab) setActiveTab(detailReturnTab);
                else setAccountDetailId(null);
              }}
              backLabel={detailReturnTab === "investments" ? "← Investments" : undefined}
              onOpenTransactions={() => setActiveTab("ledger")}
              onOpenPayment={openPayment}
              onMessage={(text, kind) => setStatus(text, kind)}
              onDataChanged={async () => {
                await refresh();
                await refreshHoldings();
              }}
              focus={detailFocus}
            />
          )}

          {activeTab === "accounts" && !accountDetail && dashboardSnapshot && applicationCalls.loaded.has("list_assets") && (
            <Suspense fallback={null}>
              <AccountsView
                onOpenHelp={openHelpFor}
                accounts={accounts}
                idleDays={idleAccountDaysById}
                idleOnly={accountsIdleOnly}
                onShowAllAccounts={() => setAccountsIdleOnly(false)}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
                manualAssetsTotal={sumMoney(assets.map((a) => a.value))}
                netWorthHistory={netWorthHistory}
                accountContributionDeltas={accountContributionDeltas}
                onSetStartingBalance={handleSetStartingBalance}
                onSetBalanceOverride={handleSetBalanceOverride}
                onUpdateAccountType={handleUpdateAccountType}
                onDeleteAccount={handleDeleteAccount}
                onSetAccountDetails={handleSetAccountDetails}
                familyMembers={familyMembers}
                onSetAccountMember={handleSetAccountMember}
                onSetAccountIcon={handleSetAccountIcon}
                onSetAccountHidden={handleSetAccountHidden}
                onAddAccount={handleNewAccount}
                onOpenAccountDetail={(id, focus) => {
                  setDetailFocus(focus ?? null);
                  setAccountDetailId(id);
                }}
                assets={assets}
                onCreateAsset={handleCreateAsset}
                onUpdateAssetValue={handleUpdateAssetValue}
                onSetAssetMember={handleSetAssetMember}
                onDeleteAsset={handleDeleteAsset}
              />
            </Suspense>
          )}

          {activeTab === "reports" && !pendingSetupImport && (
            <Suspense fallback={null}>
              <ReportsView
                initialTab={reportRestore?.view.tab ?? pageStartTab.reports}
                initialPreset={reportRestore?.view.preset ?? reportsInitialPreset(dashboardReturn, dashboardPreset)}
                focusCategory={reportRestore?.category}
                preset={reportSelections.reportsPreset}
                onSetPreset={(preset) => setReportSelection({ reportsPreset: preset })}
                onOpenTransactions={(drill) => {
                  setReportDrill(drill);
                  openLedgerFiltered(drillLedgerFilter(drill));
                }}
                onOpenHelp={openHelpFor}
                onOpenTransactionSetup={() => setActiveTab("ledger")}
                accounts={accounts}
                transactions={transactions}
                assets={assets}
                familyMembers={familyMembers}
                dataRevision={dependentRevision}
                onExportCsv={handleExportReportsCsv}
                onPrint={() => window.print()}
                onSavePdf={handleSaveReportPdf}
                onOpenBudget={() => setActiveTab("budget")}
                layoutWidgets={layoutWidgets}
                onPinWidget={(id) => addWidgetToDashboard(id, true)}
              />
            </Suspense>
          )}

          {activeTab === "settings" && (
            <Suspense fallback={null}>
              <SettingsView
                jumpRequest={settingsJump}
                folderImportsCard={<FolderImportsSettings accounts={accounts} onChanged={() => void folderImports.refresh()} />}
                onOpenHelp={openHelpFor}
                appVersion={appVersion}
                dataFileLocation={dataFileLocation}
                onRelocateDataFile={handleRelocateDataFile}
                onExportDatabase={handleExportDatabase}
                backups={backups}
                onCreateBackupNow={handleCreateBackupNow}
                onRestoreBackup={handleRestoreBackup}
                backupCopyDir={backupCopyDir}
                onSetBackupCopyDir={handleSetBackupCopyDir}
                onBrowseBackupCopyDir={handleBrowseBackupCopyDir}
                profiles={profiles}
                onCreateProfile={handleCreateProfile}
                onUseExistingDataFile={handlePickExistingDataFile}
                onSwitchProfile={handleSwitchProfile}
                onRenameProfile={handleRenameProfile}
                onSetProfileIcon={handleSetProfileIcon}
                onDeleteProfile={handleDeleteProfile}
                onProtected={() => onDataFileChanged("Profile protection updated.", "settings")}
                livePriceSettings={livePriceSettings}
                onSetLivePriceApiKey={handleSetLivePriceApiKey}
                onRefreshLivePrices={handleRefreshLivePrices}
                appSettings={appSettings}
                onSetApplyToDebtEnabled={handleSetApplyToDebtEnabled}
                onSetSplitPurchasesEnabled={handleSetSplitPurchasesEnabled}
                onSetEnvelopeCapsEnabled={handleSetEnvelopeCapsEnabled}
                onSetRolloverEnabled={handleSetRolloverEnabled}
                onSetAutoLinkTransfers={handleSetAutoLinkTransfers}
                onSetSafeToSpendEnabled={handleSetSafeToSpendEnabled}
                onSetBudgetExclusionEnabled={handleSetBudgetExclusionEnabled}
                themeStyle={themeStyle}
                onSetThemeStyle={setThemeStyle}
                appearance={appearance}
                onSetAppearance={setAppearance}
                theme={theme}
                onSetTheme={setTheme}
                resolvedTheme={resolvedTheme}
                privacyAutoHide={privacyPrefs.autoHide}
                onSetPrivacyAutoHide={(autoHide) => setPrivacyPrefs((p) => ({ ...p, autoHide }))}
                status={status}
                onDownloadSetupTemplate={handleDownloadSetupTemplate}
                onImportSetupData={handleImportSetupData}
                backgroundSettings={backgroundSettings}
                onSetTray={handleSetTray}
                onSetAutostart={handleSetAutostart}
                onSendTestReminder={handleSendTestReminder}
                showBillNamesInReminders={showBillNamesInReminders}
                onSetShowBillNamesInReminders={handleSetShowBillNamesInReminders}
                categories={usedCategories}
                onRulesApplied={() => void refresh()}
                onMessage={(text, kind) => setStatus(text, kind)}
              />
            </Suspense>
          )}
          </>
          )}

          {dialog?.kind === "newAccount" && (
            <NewAccountDialog
              familyMembers={familyMembers}
              existingAccountNames={accounts.map((a) => a.name)}
              onCancel={() => {
                dialog.resolve(null);
                setDialog(null);
              }}
              onSubmit={(name, accountType, startingBalance, institution, mask, memberId, iconKey) => {
                dialog.resolve({ name, accountType, startingBalance, institution, mask, memberId, iconKey });
                setDialog(null);
              }}
            />
          )}
          {dialog?.kind === "newCategory" && (
            <NewCategoryDialog
              onCancel={() => {
                dialog.resolve(null);
                setDialog(null);
              }}
              onSubmit={async (name, iconKey) => {
                try {
                  await invoke("create_category", { name, iconKey });
                  await refresh();
                } catch (e) {
                  setStatus(errorMessage(e));
                }
                dialog.resolve(name);
                setDialog(null);
              }}
            />
          )}
          {dialog?.kind === "importAccount" && (
            <ChooseImportAccountDialog
              accounts={accounts}
              onCancel={() => {
                dialog.resolve(null);
                setDialog(null);
              }}
              onChoose={(id) => {
                dialog.resolve(id);
                setDialog(null);
              }}
              onNewAccount={() => {
                dialog.resolve("new");
                setDialog(null);
              }}
            />
          )}
          {dialog?.kind === "confirmInvert" && (
            <ConfirmInvertDialog
              accountName={dialog.accountName}
              suggestion={dialog.suggestion}
              samples={dialog.samples}
              onAbort={() => {
                dialog.resolve(null);
                setDialog(null);
              }}
              onCancel={() => {
                dialog.resolve(false);
                setDialog(null);
              }}
              onConfirm={() => {
                dialog.resolve(true);
                setDialog(null);
              }}
            />
          )}
          {dialog?.kind === "columnMapping" && (
            <ColumnMappingDialog
              inspection={dialog.inspection}
              accountName={dialog.accountName}
              changing={dialog.changing}
              onCancel={() => {
                dialog.resolve(null);
                setDialog(null);
              }}
              onConfirm={(map) => {
                dialog.resolve(map);
                setDialog(null);
              }}
            />
          )}
          {dialog?.kind === "csvExportWarning" && (
            <CsvExportWarningDialog
              onCancel={() => {
                dialog.resolve(false);
                setDialog(null);
              }}
              onConfirm={() => {
                dialog.resolve(true);
                setDialog(null);
              }}
            />
          )}
          {addWidgetModalOpen && (
            <AddWidgetDialog
              currentWidgets={layoutWidgets}
              accounts={accounts}
              buckets={buckets}
              holdings={holdings}
              safeToSpendEnabled={appSettingsLoaded && appSettings.safe_to_spend_enabled}
              categories={usedCategories}
              tags={allTags}
              savedFilters={savedFilters}
              onAdd={(id) => addWidgetToDashboard(id, false)}
              onCancel={() => setAddWidgetModalOpen(false)}
            />
          )}
          {manageCategoriesOpen && (
            <ManageCategoriesDialog
              categories={usedCategories}
              categoryIconMap={categoryIconMap}
              onCancel={() => setManageCategoriesOpen(false)}
              onCreate={handleCreateCategory}
              onSetIcon={handleSetCategoryIcon}
              onRename={handleRenameCategory}
              onDelete={handleDeleteCategory}
            />
          )}
          {paletteOpen && <CommandPalette entries={paletteEntries} onRun={runPaletteEntry} onClose={() => setPaletteOpen(false)} />}
          {manualLogOut.needsConfirmation && (
            <ModalShell title="Log out?" onCancel={manualLogOut.cancel}>
              <p className="modal-message">Logging out now will discard anything you haven't saved.</p>
              <div className="modal-actions">
                <button type="button" className="modal-secondary" autoFocus onClick={manualLogOut.cancel}>Keep editing</button>
                <button type="button" onClick={() => void manualLogOut.confirm()}>Discard and log out</button>
              </div>
            </ModalShell>
          )}
          {manualLock.needsConfirmation && (
            <ModalShell title="Lock this profile?" onCancel={manualLock.cancel}>
              <p className="modal-message">Locking now will discard anything you haven't saved.</p>
              <div className="modal-actions">
                <button type="button" className="modal-secondary" autoFocus onClick={manualLock.cancel}>Keep editing</button>
                <button type="button" onClick={() => void manualLock.confirm()}>Discard and lock</button>
              </div>
            </ModalShell>
          )}
          {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
          {inbox && (
            <ImportInboxDialog
              items={inbox}
              categories={usedCategories}
              onSetCategory={handleInboxSetCategory}
              onDelete={handleInboxDelete}
              onDismiss={handleInboxDismiss}
              onClose={() => void closeInbox()}
            />
          )}
          {monthReview && (
            <MonthReviewDialog
              review={monthReview}
              goals={buckets}
              onCategorize={handleReviewCategorize}
              onFinish={() => void handleFinishMonthReview()}
              onCancel={() => setMonthReview(null)}
            />
          )}
          {transferReviewOpen && (
            <TransferReviewDialog
              pairs={transferCandidatePairs}
              onLink={handleLinkTransfers}
              onDismiss={handleDismissTransferCandidates}
              onDismissAll={handleDismissAllTransferCandidates}
              onCancel={() => setTransferReviewOpen(false)}
            />
          )}
          {receiptsFor && (
            <ReceiptsDialog
              transaction={receiptsFor}
              isProtected={profiles.find((p) => p.is_active)?.is_password_protected ?? false}
              onClose={() => setReceiptsFor(null)}
              onChanged={receipts.reload}
            />
          )}
          {notesDialogFor && (
            <TransactionNotesDialog
              transaction={notesDialogFor}
              onSave={(notes) => handleSaveNotes(notesDialogFor.id, notes)}
              onClose={() => setNotesDialogFor(null)}
            />
          )}
          {autoLinkReviewOpen && (
            <AutoLinkedReviewDialog
              pairs={autoLinkedPairs}
              onUnlink={(outId) => void handleUnlinkTransfer(outId)}
              onLooksRight={(outIds) => void handleMarkAutoLinksReviewed(outIds)}
              onClose={() => setAutoLinkReviewOpen(false)}
            />
          )}

          {manageFamilyMembersOpen && (
            <ManageFamilyMembersDialog
              members={familyMembers}
              onCancel={() => setManageFamilyMembersOpen(false)}
              onCreate={handleCreateFamilyMember}
              onRename={handleRenameFamilyMember}
              onDelete={handleDeleteFamilyMember}
            />
          )}
          {choosingExistingSource && (
            <ChooseExistingDataSourceDialog
              onCancel={() => setChoosingExistingSource(false)}
              onDatabase={() => void handlePickExistingDatabase()}
              onPackage={() => void handlePickProtectedPackage()}
            />
          )}
          {pendingExistingDbPath && (
            <UseExistingDataFileDialog
              path={pendingExistingDbPath}
              isProtectedPackage={pendingExistingIsProtected}
              requiresPassword={pendingExistingRequiresPassword}
              onCancel={() => {
                setPendingExistingDbPath(null);
                setPendingExistingIsProtected(false);
                setPendingExistingRequiresPassword(false);
              }}
              onSubmit={handleAddExistingProfile}
            />
          )}
          {pendingProtectedSwitch && (
            <SwitchToProtectedProfileDialog
              profileName={pendingProtectedSwitch.name}
              onCancel={() => setPendingProtectedSwitch(null)}
              onSubmit={async (password) => {
                // unlock_profile only ever resolves once it has already hot-swapped the live backend
                // connection to the new profile — onDataFileChanged (not the profile-lock-state-changed
                // broadcast, which StartupGate alone listens to) is what actually remounts this App
                // instance so it refetches everything for the newly-active profile: StartupGate stays on
                // its own "open" status across this whole switch, so its event subscription never fires
                // a re-render that would change what it renders.
                await unlockProfile(pendingProtectedSwitch.id, password);
                const name = pendingProtectedSwitch.name;
                setPendingProtectedSwitch(null);
                onDataFileChanged(`Switched to "${name}".`);
              }}
            />
          )}
          {transactionMove.dialog && (
            <MoveTransactionsDialog
              dialog={transactionMove.dialog}
              hiddenByFilter={moveHiddenByFilter}
              onCancel={transactionMove.cancel}
              onConfirm={() => void transactionMove.confirm()}
              onReviewAgain={transactionMove.reviewAgain}
              onReloadAndClose={() => void transactionMove.reloadAndClose()}
              onSetBalance={transactionMove.setBalance}
              onReviewBalances={transactionMove.reviewBalances}
              onChangeBalances={transactionMove.changeBalances}
            />
          )}
          {newTransactionOpen && (
            <NewTransactionDialog
              accounts={accounts}
              categories={categoryOptions}
              familyMembers={familyMembers}
              defaultAccountId={pickDefaultAccountId(accounts, getLastUsedAccountId())}
              budgetActuals={planningSnapshot?.report.budget_actuals ?? []}
              budgetReadReady={planningSnapshot !== null}
              budgetLoading={planningRead.state?.loading ?? true}
              budgetError={planningRead.state?.error?.message ?? null}
              onRetryBudgets={() => void loadPlanning(dashboardKey, client => client.reportSummary()).catch(() => {})}
              onCancel={() => setNewTransactionOpen(false)}
              onSubmit={handleCreateManualTransaction}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Forces a full re-fetch of every piece of app state after the data file
 * underneath it changes (relocate/restore) — remounting under a fresh `key`
 * re-runs every one of `App`'s mount-time effects from scratch, the same as
 * a real app restart would, without ever closing or reopening the native
 * window. A real restart (via `tauri-plugin-process`'s `relaunch()`) was
 * tried first and dropped: on Windows it occasionally raced the outgoing
 * WebView2 instance's teardown against the new one's startup, leaving the
 * relaunched window stuck on a native "can't reach this page" error. */
function VaultSpendApp() {
  const [reloadKey, setReloadKey] = useState(0);
  const [initialStatus, setInitialStatus] = useState("");
  const [afterSync] = useState(() => takeResumeTab() !== null);
  const [initialTab, setInitialTab] = useState<Tab>(() => (takeResumeTab() as Tab | null) ?? "dashboard");
  useEffect(clearResumeTab, []);

  return (
    <><MobilePairingPrompt /><App
      key={reloadKey}
      initialStatus={initialStatus}
      initialTab={initialTab}
      afterSync={afterSync && reloadKey === 0}
      onDataFileChanged={(message, tab = "dashboard") => {
        setInitialStatus(message);
        setInitialTab(tab);
        setReloadKey((k) => k + 1);
      }}
    /></>
  );
}

export default VaultSpendApp;
