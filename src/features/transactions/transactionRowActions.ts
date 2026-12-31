import type { Transaction } from "../../shared/lib/types";

export type TransactionRowActionId = "edit" | "split" | "principal" | "applyDebt" | "note" | "tag" | "receipts" | "budget" | "delete";

export interface TransactionRowActionContext {
  /** Settings > "Split purchases" is on. */
  splitEnabled: boolean;
  /** Settings > "Apply payments to a debt" is on. */
  debtEnabled: boolean;
  /** The row's own account is a loan, where a payment's principal is set directly. */
  isLoanAccount: boolean;
  /** There is a loan or card to apply to, and this row isn't on a credit card. */
  canApplyToDebt: boolean;
  /** The loan payment already has its principal set (Reset sits under the description). */
  hasPrincipalOverride: boolean;
  /** The payment is already applied to a debt (Undo sits under the description). */
  hasAppliedDebt: boolean;
  /** Settings > "Exclude from budget" is on. */
  budgetExclusionEnabled: boolean;
  /** The row is a transfer, which is already left out of the budget. */
  isTransfer: boolean;
  /** A phone also offers Edit, since tappable text is easy to miss there. */
  phone?: boolean;
  /** Receipts stay on the computer, so a phone has no menu item for them. */
  receiptsEnabled?: boolean;
}

/** Which items a ledger row's `⋯` menu offers, in order. Pure, so the rules are tested on their own. */
export function transactionRowActions(
  t: Pick<Transaction, "amount" | "split_count" | "notes" | "excluded_from_budget">,
  ctx: TransactionRowActionContext,
): { id: TransactionRowActionId; label: string }[] {
  const actions: { id: TransactionRowActionId; label: string }[] = [];
  if (ctx.phone) actions.push({ id: "edit", label: "Edit" });
  if (ctx.splitEnabled) actions.push({ id: "split", label: t.split_count > 0 ? "Edit splits" : "Split" });
  if (ctx.isLoanAccount) {
    if (ctx.debtEnabled && !ctx.hasPrincipalOverride) actions.push({ id: "principal", label: "Split principal" });
  } else if (ctx.debtEnabled && ctx.canApplyToDebt && parseFloat(t.amount) < 0 && !ctx.hasAppliedDebt) {
    actions.push({ id: "applyDebt", label: "Apply to a debt" });
  }
  actions.push({ id: "note", label: t.notes ? "Edit note" : "Add note" });
  actions.push({ id: "tag", label: "Add tag" });
  if (ctx.receiptsEnabled) actions.push({ id: "receipts", label: "Receipts" });
  if (ctx.budgetExclusionEnabled && !ctx.isTransfer) {
    actions.push({ id: "budget", label: t.excluded_from_budget ? "Include in budget" : "Exclude from budget" });
  }
  actions.push({ id: "delete", label: "Delete" });
  return actions;
}
