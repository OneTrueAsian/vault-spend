import "../../transactions/AccountsCards.css";
import { formatAmount } from "../../../shared/lib/format";
import { hiddenAccountCount } from "../../../shared/lib/hiddenAccounts";
import { SegmentBar } from "../../../shared/ui/SegmentBar";
import { ownAndOwe, propertyFigures } from "../../transactions/ownOwe";
import type { CardModule } from "./types";

/** The Accounts page's "What you own and owe" card, with the "What you own" total from its tiles. */
export const ownAndOweCard: CardModule = {
  id: "own_and_owe",
  render: (ctx) => {
    const head = (
      <div className="card-head">
        <span className="reports-section-title">What you own and owe</span>
      </div>
    );
    const property = propertyFigures(ctx.assets).total;
    if (ctx.accounts.length === 0 && property === 0) return <>{head}<p className="empty-state">No accounts yet.</p></>;

    const { assetsTotal, netWorth, ownKinds, oweKind } = ownAndOwe(ctx.accounts, property);
    const hidden = hiddenAccountCount(ctx.accounts);
    return (
      <>
        {head}
        <div className="own-owe" data-own-owe>
          <SegmentBar
            rows={[
              { label: "Own", segments: ownKinds },
              { label: "Owe", segments: [oweKind] },
            ]}
            caption="What you own and what you owe, by kind of money"
          />
          <ul className="chart-legend own-owe-key" data-own-owe-key>
            {[...ownKinds, oweKind].map((k) => (
              <li className="chart-legend-item" key={k.label}>
                <span className="chart-legend-swatch" style={{ background: k.color }}></span>
                {k.label} <strong>{formatAmount(k.amount)}</strong>
              </li>
            ))}
          </ul>
          <p data-own-owe-total>
            What you own <strong>{formatAmount(assetsTotal)}</strong>
          </p>
          <p className="own-owe-net" data-own-owe-net>
            Net worth {formatAmount(netWorth)}
          </p>
          {hidden > 0 && (
            <p className="field-hint hidden-accounts-note">
              Includes {hidden} hidden account{hidden === 1 ? "" : "s"}.
            </p>
          )}
        </div>
      </>
    );
  },
  target: () => ({ page: "accounts" }),
};
