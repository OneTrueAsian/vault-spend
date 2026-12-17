import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CARD_REGISTRY } from "../features/dashboard/cards/cardRegistry";
import type { CardContext } from "../features/dashboard/cards/types";
import { cashFlowNeeds, investmentNeeds, snapshotNeeded } from "./dashboardReturn";

// A card that reads the Reports snapshot says "Loading…" until it arrives. If snapshotNeeded does not list it, the
// snapshot is never fetched and the card stays on "Loading…" for good, so the list must match the registry.
it("snapshotNeeded lists exactly the registry cards that wait for the Reports snapshot", () => {
  const ctx: CardContext = {
    accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, comparisonsConfigured: true,
    // App hands the Investments cards their data without waiting for the snapshot (VS-120).
    investmentCards: {
      holdings: [], history: [], targets: [], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
      livePrices: null, moneyPutIn: null, moneyPutInFailed: false,
    },
    formatAmount: (a) => a, onOpenReport: () => {},
  };
  const waiting = Object.values(CARD_REGISTRY)
    .filter((m) => !m!.id.startsWith("comparison_")) // the comparison cards wait for their own read
    .filter((m) => !Object.values(cashFlowNeeds([m!.id])).some(Boolean)) // as do the Cash Flow cards
    .filter((m) => !investmentNeeds([m!.id]).moneyPutIn) // and Money put in (VS-120)
    .filter((m) => renderToStaticMarkup(<>{m!.render(ctx, "summary")}</>).includes("Loading…"))
    .map((m) => m!.id)
    .sort();
  expect(waiting.length).toBeGreaterThanOrEqual(5);
  expect(waiting.filter((id) => !snapshotNeeded([id]))).toEqual([]);
  const listed = Object.values(CARD_REGISTRY).map((m) => m!.id).filter((id) => snapshotNeeded([id])).sort();
  expect(listed).toEqual(waiting);
});
