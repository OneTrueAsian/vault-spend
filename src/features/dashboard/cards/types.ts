import type { Account, Asset, FamilyMember, Transaction } from "../../../shared/lib/types";
import type { CardDetail, FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import type { RangePreset } from "../../../shared/lib/reportRange";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";
import type { ReportSelections } from "../../../shared/lib/reportSelections";
import type { MemberBudgetActual, Recurring, RecurringTotals, ReportBudgetLine } from "../../../shared/lib/types";
import type { AllocationTarget, BillAwareForecast, CashFlow, CategoryAmount, DebtPayoffPlan, Holding, InvestmentAccumulation, PortfolioPoint, YoyCashFlow } from "../../../shared/lib/types";
import type { ComparisonsReport } from "../../comparisons/types";

/** Where a card's "Open full report" link goes: a page, and when it has them, a tab and a date range. */
export type ReportTarget = {
  page: "reports" | "cashflow" | "investments" | "budget" | "recurring" | "accounts" | "transactions" | "household" | "goals";
  tab?: string;
  preset?: RangePreset;
  /** The investment account to bring into view on the Investments page (VS-120). */
  account?: string;
};

export type CashFlowRead = "cashFlow" | "yoy" | "forecast" | "month" | "sixMonths" | "debtPlan";

/** What the Cash Flow cards are drawn from (VS-119). Each figure is null until it has been read for the current selection. */
export type CashFlowCardsData = {
  /** The saved Cash Flow range in months (3 or 6), for `cashFlow` and `yoy`. */
  range: number;
  cashFlow: CashFlow | null;
  yoy: YoyCashFlow | null;
  /** The horizon in days that `forecast` is for. */
  forecastDays: number;
  forecast: BillAwareForecast | null;
  /** The month Top merchants shows, for `monthData` and `previousMonthSpending`. */
  month: { year: number; month: number };
  monthData: CashFlow | null;
  previousMonthSpending: CategoryAmount[];
  sixMonths: ReportSnapshot | null;
  debt: ReportSelections["debt"];
  debtPlan: DebtPayoffPlan | null;
  /** True for a read that failed for the current selection. */
  failed: Partial<Record<CashFlowRead, boolean>>;
};

/** What the Investments cards are drawn from (VS-120). */
export type InvestmentCardsData = {
  holdings: Holding[];
  history: PortfolioPoint[];
  targets: AllocationTarget[];
  goal: ReportSelections["goalProjection"];
  /** Null until the live price settings have been read. */
  livePrices: { enabled: boolean; lastTried: string | null } | null;
  /** Null until read, which happens only while the "Money put in" card is on the Dashboard. */
  moneyPutIn: { accumulations: InvestmentAccumulation[]; inflationPct: string } | null;
  moneyPutInFailed: boolean;
};

/** What a Reports card is drawn from: the Dashboard's own data plus the report data its page fetches. */
export type CardContext = {
  accounts: Account[];
  assets: Asset[];
  transactions: Transaction[];
  familyMembers: FamilyMember[];
  reportsPreset: RangePreset;
  reportSnapshot: ReportSnapshot | null;
  reportSnapshotLoading: boolean;
  comparisons: ComparisonsReport | null;
  /** True when the last snapshot or comparisons load failed, so a card can say so instead of staying empty. */
  reportSnapshotFailed: boolean;
  comparisonsFailed: boolean;
  /** Whether comparisons are set up: null until the first read arrives. Left out, it means not read yet. */
  comparisonsConfigured?: boolean | null;
  /** Left out, no Cash Flow figures have been read. */
  cashFlowCards?: CashFlowCardsData;
  /** Left out while the saved choices are still loading. */
  investmentCards?: InvestmentCardsData;
  /** This month's budget lines. Left out, there is no report to read them from. */
  budget?: { monthLabel: string; lines: ReportBudgetLine[] };
  /** The recurring items and the backend's totals for them, as the Recurring page has them. */
  recurring?: { items: Recurring[]; totals: RecurringTotals };
  /** Today's month, whatever the Budget and Household pages are showing (VS-121). `memberActuals` is null until
   * read, which happens only while the "Budget by person" card is on the Dashboard. */
  household?: { monthLabel: string; year: number; month: number; memberActuals: MemberBudgetActual[] | null; failed: boolean };
  formatAmount: (amount: string) => string;
  onOpenReport: (target: ReportTarget) => void;
};

export type CardModule = {
  id: FixedWidgetId;
  render: (ctx: CardContext, detail: CardDetail) => React.ReactNode;
  target: (ctx: CardContext) => ReportTarget;
};
