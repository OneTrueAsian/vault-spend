import "../../transactions/AccountsCards.css";
import { formatAmount } from "../../../shared/lib/format";
import { assetTypeLabel } from "../../investments/PropertyAssets";
import { propertyFigures } from "../../transactions/ownOwe";
import type { CardModule } from "./types";

/** The Accounts page's property and valuables: the total and the 5 most valuable, all at Full detail. */
export const propertyValuablesCard: CardModule = {
  id: "property_valuables",
  render: (ctx, detail) => {
    const { total, sorted } = propertyFigures(ctx.assets);
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Property and valuables</span>
        {sorted.length > 0 && <span className="account-group-total">{formatAmount(total)}</span>}
      </div>
    );
    if (!sorted.length) return <>{head}<p className="empty-state">No property or valuables added yet.</p></>;

    const shown = detail === "full" ? sorted : sorted.slice(0, 5);
    return (
      <>
        {head}
        {shown.map((a) => (
          <div className="suggested-row" key={a.id} data-property-row>
            <div className="suggested-info">
              <div className="account-name-cell" style={{ overflowWrap: "anywhere" }}>{a.name}</div>
              <span className="account-col">{assetTypeLabel(a.asset_type)}</span>
            </div>
            <span className="suggested-amt">{formatAmount(a.value)}</span>
          </div>
        ))}
        {sorted.length > shown.length && <p className="account-col" data-property-more>{sorted.length - shown.length} more</p>}
      </>
    );
  },
  target: () => ({ page: "accounts" }),
};
