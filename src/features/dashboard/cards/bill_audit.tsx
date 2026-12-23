import { cadenceLabel } from "../../../shared/lib/cadence";
import { formatAmount } from "../../../shared/lib/format";
import { auditBills, normalizedMonthlyCost } from "../../budgets/recurringFigures";
import type { CardModule } from "./types";

/** The Recurring page's Audit view for bills that are not cancelled: the 5 highest monthly costs, all at Full detail. */
export const billAuditCard: CardModule = {
  id: "bill_audit",
  render: (ctx, detail) => {
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Bill costs</span>
        <span className="field-hint">Cost a month</span>
      </div>
    );
    const items = ctx.recurring?.items ?? [];
    const bills = auditBills(items);
    if (!bills.length) return <>{head}<p className="empty-state">{items.length ? "No bills yet." : "No recurring items yet."}</p></>;

    const shown = detail === "full" ? bills : bills.slice(0, 5);
    return (
      <>
        {head}
        {shown.map((bill) => (
          <div className="suggested-row" key={bill.id} data-bill-cost>
            <div className="suggested-info">
              <div className="account-name-cell" style={{ overflowWrap: "anywhere" }}>{bill.merchant}</div>
              <span className="account-col">{cadenceLabel(bill.cadence)}</span>
            </div>
            <span className="suggested-amt">{formatAmount(normalizedMonthlyCost(bill).toFixed(2))}</span>
          </div>
        ))}
        {bills.length > shown.length && <p className="account-col" data-bill-more>{bills.length - shown.length} more</p>}
      </>
    );
  },
  target: () => ({ page: "recurring", tab: "audit" }),
};
