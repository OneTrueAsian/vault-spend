import { ScrollRegion } from "../../../shared/ui/ScrollRegion";
import { allocationRows, driftStatus, targetsTotal } from "../../investments/allocation";
import { driftText, targetsSummary } from "../../investments/investmentFigures";
import type { CardModule } from "./types";

/** The Investments page's Target allocation, to read only: each kind now, its target and how far off it is. */
export const targetAllocationCard: CardModule = {
  id: "target_allocation",
  render: (ctx) => {
    const data = ctx.investmentCards;
    const head = (
      <div className="card-head">
        <span className="reports-section-title">Target allocation</span>
      </div>
    );
    const message = (text: string) => <>{head}<p className="empty-state">{text}</p></>;

    if (!data) return message("Loading…");
    // Saved targets alone would draw every kind at 0%.
    if (data.holdings.length === 0) return message("No holdings yet.");
    const hasTargets = data.targets.length > 0;
    const total = targetsTotal(data.targets);

    return (
      <>
        {head}
        <ScrollRegion className="table-scroll report-card-scroll" label="Target allocation by kind">
          <table className="ledger">
            <thead>
              <tr>
                <th>Kind</th>
                <th className="amount-col">Now</th>
                {hasTargets && <th className="amount-col">Target</th>}
                {hasTargets && <th>Drift</th>}
              </tr>
            </thead>
            <tbody>
              {allocationRows(data.holdings, data.targets).map((r) => (
                <tr key={r.assetClass}>
                  <td>{r.assetClass}</td>
                  <td className="amount-col">{r.currentPct.toFixed(1)}%</td>
                  {hasTargets && <td className="amount-col">{r.targetPct === null ? "—" : `${r.targetPct}%`}</td>}
                  {hasTargets && <td><span className={r.driftPoints === null ? "account-col" : `drift-${driftStatus(r.driftPoints)}`}>{driftText(r)}</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        <p className={total === 0 || Math.abs(total - 100) < 0.05 ? "modal-message-secondary" : "drift-over"}>{targetsSummary(data.targets)}</p>
      </>
    );
  },
  target: () => ({ page: "investments", tab: "mix" }),
};
