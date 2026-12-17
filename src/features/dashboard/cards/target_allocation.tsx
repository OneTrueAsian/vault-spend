import { allocationRows, driftStatus } from "../../investments/allocation";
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

    return (
      <>
        {head}
        <div className="table-scroll">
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
                  {hasTargets && <td><span className={`drift-${driftStatus(r.driftPoints)}`}>{driftText(r)}</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="modal-message-secondary">{targetsSummary(data.targets)}</p>
      </>
    );
  },
  target: () => ({ page: "investments", tab: "mix" }),
};
