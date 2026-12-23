// VS-120: the one read the Investments cards need beyond what App already holds.
import { useEffect } from "react";
import type { InvestmentCardsData } from "../features/dashboard/cards/types";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import type { InvestmentAccumulation } from "../shared/lib/types";
import { useKeyedRead } from "./cashFlowCardsData";
import { investmentNeeds } from "./dashboardReturn";

type Invoke = <T>(command: string) => Promise<T>;

/** What "Money put in" is drawn from, read while its card is on the showing Dashboard: again on every entry
 * (plan saves bump no revision) and when `revision` changes. A failed read is only flagged, for the card to say. */
export function useMoneyPutIn(invoke: Invoke, cardsReady: boolean, widgets: readonly WidgetId[], revision: string): Pick<InvestmentCardsData, "moneyPutIn" | "moneyPutInFailed"> {
  const { held, failedKey, load } = useKeyedRead<NonNullable<InvestmentCardsData["moneyPutIn"]>>();
  const wanted = cardsReady && investmentNeeds(widgets).moneyPutIn;
  useEffect(() => {
    if (!wanted) return;
    load("all", async () => {
      const [accumulations, inflationPct] = await Promise.all([
        invoke<InvestmentAccumulation[]>("list_investment_accumulation"),
        invoke<string>("get_inflation_pct"),
      ]);
      return { accumulations, inflationPct };
    }).catch(() => {});
  }, [invoke, wanted, revision, load]);
  return { moneyPutIn: held?.value ?? null, moneyPutInFailed: failedKey !== null };
}
