/** Figures the Investments page and its Dashboard cards both show (VS-120), so the two cannot disagree. */
import { categoryColor } from "../../shared/ui/categoryPalette";
import { driftStatus, targetsTotal, type AllocationRow } from "./allocation";

/** What the holdings are in, per kind, in the order each kind first appears: the ring and bar colours follow it. */
export function donutData(holdings: { asset_class: string | null; value: string }[]) {
  const byClass = new Map<string, number>();
  for (const h of holdings) {
    const key = h.asset_class ?? "Other";
    byClass.set(key, (byClass.get(key) ?? 0) + parseFloat(h.value));
  }
  return Array.from(byClass.entries()).map(([label, value], i) => ({ label, value, color: categoryColor(i) }));
}

/** How far a kind is from its target; a dash when it has none. */
export function driftText({ driftPoints }: Pick<AllocationRow, "driftPoints">): string {
  if (driftPoints === null) return "—";
  const status = driftStatus(driftPoints);
  const side = status === "over" ? " over" : status === "under" ? " under" : "";
  return `${driftPoints > 0 ? "+" : ""}${driftPoints.toFixed(1)} pts${side}`;
}

/** The sentence under the target table. */
export function targetsSummary(targets: { percent: string }[]): string {
  const total = targetsTotal(targets);
  if (total === 0) return "No targets set.";
  return `Targets add up to ${Number(total.toFixed(1))}%${Math.abs(total - 100) < 0.05 ? "." : " — they should total 100%."}`;
}
