import type { Account, Asset, FamilyMember, Transaction } from "../../../shared/lib/types";
import type { CardDetail, FixedWidgetId } from "../../../shared/lib/dashboardLayout";
import type { RangePreset } from "../../../shared/lib/reportRange";
import type { ReportSnapshot } from "../../../shared/native/financialContracts";
import type { ComparisonsReport } from "../../comparisons/types";

/** Where a card's "Open full report" link goes: a page, and when it has them, a tab and a date range. */
export type ReportTarget = {
  page: "reports" | "cashflow" | "investments" | "budget" | "recurring" | "accounts" | "transactions" | "household" | "goals";
  tab?: string;
  preset?: RangePreset;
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
  formatAmount: (amount: string) => string;
  onOpenReport: (target: ReportTarget) => void;
};

export type CardModule = {
  id: FixedWidgetId;
  render: (ctx: CardContext, detail: CardDetail) => React.ReactNode;
  target: (ctx: CardContext) => ReportTarget;
};
