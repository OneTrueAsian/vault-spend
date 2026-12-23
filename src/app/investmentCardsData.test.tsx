// @vitest-environment jsdom
// VS-120: the read behind the "Money put in" card's data.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import { useMoneyPutIn } from "./investmentCardsData";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Pending = { command: string; resolve: (value: unknown) => void; reject: (error: unknown) => void };

function mount() {
  const calls: Pending[] = [];
  const invoke = <T,>(command: string) => new Promise<T>((resolve, reject) => calls.push({ command, resolve: resolve as (v: unknown) => void, reject }));
  let result!: ReturnType<typeof useMoneyPutIn>;
  function Probe({ cardsReady, widgets, revision }: { cardsReady: boolean; widgets: WidgetId[]; revision: string }) {
    result = useMoneyPutIn(invoke, cardsReady, widgets, revision);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const show = (cardsReady = true, widgets: WidgetId[] = ["money_put_in"], revision = "1") =>
    act(async () => root.render(<Probe cardsReady={cardsReady} widgets={widgets} revision={revision} />));
  /** Answers the latest (or the given) pair of calls. */
  const answer = (inflationPct: string, pair = calls.slice(-2)) =>
    act(async () => {
      pair[0].resolve([]);
      pair[1].resolve(inflationPct);
    });
  return { calls, show, answer, result: () => result };
}

describe("useMoneyPutIn", () => {
  it("reads nothing while the card is not on the layout or the Dashboard is not showing", async () => {
    const t = mount();
    await t.show(true, ["holdings"]);
    await t.show(false);
    expect(t.calls).toEqual([]);
    expect(t.result()).toEqual({ moneyPutIn: null, moneyPutInFailed: false });
  });

  it("reads both figures, and again on every Dashboard entry and revision change, but not on other renders", async () => {
    const t = mount();
    await t.show();
    expect(t.calls.map((c) => c.command)).toEqual(["list_investment_accumulation", "get_inflation_pct"]);
    await t.answer("3");
    expect(t.result().moneyPutIn).toEqual({ accumulations: [], inflationPct: "3" });
    await t.show(true, ["money_put_in", "holdings"]);
    expect(t.calls).toHaveLength(2);
    await t.show(false);
    await t.show();
    expect(t.calls).toHaveLength(4);
    await t.answer("4");
    expect(t.result().moneyPutIn?.inflationPct).toBe("4");
    await t.show(true, ["money_put_in"], "2");
    expect(t.calls).toHaveLength(6);
  });

  it("flags a failed read and clears the flag on a later success", async () => {
    const t = mount();
    await t.show();
    await act(async () => t.calls[0].reject(new Error("no")));
    expect(t.result()).toEqual({ moneyPutIn: null, moneyPutInFailed: true });
    await t.show(false);
    await t.show();
    await t.answer("3");
    expect(t.result()).toEqual({ moneyPutIn: { accumulations: [], inflationPct: "3" }, moneyPutInFailed: false });
  });

  it("drops an older answer that arrives after a newer one", async () => {
    const t = mount();
    await t.show();
    await t.show(true, ["money_put_in"], "2");
    const [older, newer] = [t.calls.slice(0, 2), t.calls.slice(2, 4)];
    await t.answer("new", newer);
    await t.answer("old", older);
    expect(t.result().moneyPutIn?.inflationPct).toBe("new");
  });
});
