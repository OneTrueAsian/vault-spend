// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import { ComparisonCard } from "../../comparisons/ComparisonCard";
import { adjusted, comparableIncome, hidden, metric, response, result, unavailable } from "../../comparisons/testFixtures";
import type { CardStatus, CardView, MetricId } from "../../comparisons/types";
import { CARD_REGISTRY } from "./cardRegistry";
import type { CardContext } from "./types";
import { comparisonCards } from "./comparison";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const IDS = ["comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt"] as const;
const METRIC_OF: Record<(typeof IDS)[number], MetricId> = {
  comparison_income: "income", comparison_spending: "spending", comparison_savings: "savings", comparison_investments: "investments", comparison_debt: "debt",
};
const METRICS = Object.values(METRIC_OF);

function view(m: MetricId, status: CardStatus = "comparable"): CardView {
  const base = comparableIncome();
  if (status === "comparable" || status === "approximate") {
    return {
      ...base,
      metric: metric(m),
      result: result(m, status, { localValue: "120000", reference: adjusted({ metric: m }), dollarDifference: "-15000", percentDifference: "-12.5" }),
    };
  }
  return {
    ...base,
    metric: metric(m),
    result: result(m, status, { localValue: "5000", completeness: "partial" }),
  };
}

function ctx(over: Partial<CardContext> = {}): CardContext {
  return {
    accounts: [], assets: [], transactions: [], familyMembers: [],
    reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
    comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, comparisonsConfigured: true,
    formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
    ...over,
  };
}
const report = (cards: CardView[]) => response({}, cards).report;

describe("comparison cards (VS-118)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const show = (node: ReactNode) => act(() => { root.render(node); });
  const card = (id: (typeof IDS)[number], c: CardContext) => show(<div className="card">{CARD_REGISTRY[id]!.render(c, "summary")}</div>);
  const q = (sel: string) => container.querySelector(sel)?.textContent;

  it("registers one card for each of the five ids, each opening the Comparisons tab with no range and no detail", () => {
    for (const id of IDS) {
      expect(CARD_REGISTRY[id]?.id).toBe(id);
      expect(CARD_REGISTRY[id]!.target(ctx())).toEqual({ page: "reports", tab: "comparisons" });
    }
    expect(comparisonCards.map((c) => c.id)).toEqual([...IDS]);
  });

  for (const id of IDS) {
    const m = METRIC_OF[id];
    describe(id, () => {
      it("shows the same your, peer and difference figures as the page's card for a comparison", () => {
        const v = view(m);
        show(<ComparisonCard view={v} onExplore={vi.fn()} onChooseUniverse={vi.fn()} onChooseCohort={vi.fn()} />);
        const page = {
          you: q("[data-cmp-local]"),
          peer: container.querySelectorAll(".cmp-barline .cmp-amount")[1].textContent,
          difference: q("[data-cmp-difference]"),
          reference: q("[data-cmp-reference]"),
        };
        card(id, ctx({ comparisons: report([view("income"), view("spending"), view("savings"), view("investments"), view("debt")]) }));
        expect(q("[data-cmp-you]")! + q("[data-cmp-unit]")!).toBe(page.you);
        expect(q("[data-cmp-peer]")).toBe(page.peer);
        expect(q("[data-cmp-difference]")).toBe(page.difference);
        expect(q("[data-cmp-reference]")).toBe(page.reference);
        expect(page.difference).toContain("below");
        expect(container.textContent).toContain(`Compare your ${m}`);
      });

      for (const status of ["incomplete", "not_comparable", "approximate", "unreliable", "cohort_choice_required"] as CardStatus[]) {
        it(`says the same as the page's card when the status is ${status}`, () => {
          const v = view(m, status);
          show(<ComparisonCard view={v} onExplore={vi.fn()} onChooseUniverse={vi.fn()} onChooseCohort={vi.fn()} />);
          const pageNotice = q("[data-cmp-notice]");
          const pageTitle = q("[data-cmp-notice] strong");
          const pageYou = q("[data-cmp-local]") ?? null;
          const pageDiff = q("[data-cmp-difference]") ?? null;
          card(id, ctx({ comparisons: report([v]) }));
          // Two notices point at page-only controls ("Pick the one to use", "Review it under Your details below"); on a card they say where to go.
          if (status === "incomplete" || status === "cohort_choice_required") {
            expect(q("[data-cmp-notice] strong")).toBe(pageTitle);
            expect(q("[data-cmp-notice]")).not.toBe(pageNotice);
            expect(q("[data-cmp-notice]")).toContain("Open the full report");
            expect(q("[data-cmp-notice]")).not.toMatch(/Your details below|Pick the one/);
          } else expect(q("[data-cmp-notice]")).toBe(pageNotice);
          const cardYou = container.querySelector("[data-cmp-you]") ? q("[data-cmp-you]")! + q("[data-cmp-unit]")! : null;
          expect(cardYou).toBe(pageYou);
          expect(q("[data-cmp-difference]") ?? null).toBe(pageDiff);
        });
      }

      it("shows the page's no-benchmark notice and no person figure when unavailable and unconfirmed", () => {
        const v = unavailable(m);
        show(<ComparisonCard view={v} onExplore={vi.fn()} onChooseUniverse={vi.fn()} onChooseCohort={vi.fn()} />);
        const pageNotice = q("[data-cmp-notice]");
        card(id, ctx({ comparisons: report([v]) }));
        expect(q("[data-cmp-notice]")).toBe(pageNotice);
        expect(container.querySelector("[data-cmp-you]")).toBeNull();
      });

      it("says a hidden comparison is hidden", () => {
        card(id, ctx({ comparisons: report([hidden(m)]) }));
        expect(container.textContent).toContain("This comparison is hidden until you add the details it needs. Open the full report to add them.");
        expect(container.querySelector("button")).toBeNull();
      });
    });
  }

  it("says who is in the official figure when only people who hold it are counted", () => {
    const v = { ...view("investments"), result: result("investments", "comparable", { localValue: "120000", reference: adjusted({ metric: "investments", universe: "holders" }), dollarDifference: "-15000", percentDifference: "-12.5" }) };
    card("comparison_investments", ctx({ comparisons: report([v]) }));
    expect(container.textContent).toContain("Only people who hold this are in the official figure.");
    card("comparison_income", ctx({ comparisons: report([view("income")]) }));
    expect(container.textContent).not.toContain("Only people who hold this");
  });

  it("labels a balance in plain words, not \"You balance\"", () => {
    card("comparison_investments", ctx({ comparisons: report([view("investments")]) }));
    expect(container.querySelector("[data-cmp-you]")?.parentElement?.querySelector(".stat-label")?.textContent).toBe("Your balance");
    card("comparison_income", ctx({ comparisons: report([view("income")]) }));
    expect(container.querySelector("[data-cmp-you]")?.parentElement?.querySelector(".stat-label")?.textContent).toBe("Your amount per year");
  });

  it("picks its own metric's card, not the first one", () => {
    const cards = METRICS.map((m) => view(m));
    cards[1] = { ...cards[1], result: { ...cards[1].result, dollarDifference: "999" } };
    card("comparison_spending", ctx({ comparisons: report(cards) }));
    expect(q("[data-cmp-difference]")).toContain("$999 above");
  });

  it("says Couldn't load when the read failed, before anything else", () => {
    card("comparison_income", ctx({ comparisonsFailed: true, comparisonsConfigured: null }));
    expect(container.textContent).toContain("Couldn't load this. Open the full report to try again.");
  });

  it("says Loading… until the first read arrives, with or without the flag", () => {
    card("comparison_income", ctx({ comparisonsConfigured: null }));
    expect(container.textContent).toContain("Loading…");
    card("comparison_income", { ...ctx(), comparisonsConfigured: undefined });
    expect(container.textContent).toContain("Loading…");
  });

  it("says comparisons are not set up, and points to the full report, when nothing is saved", () => {
    card("comparison_debt", ctx({ comparisonsConfigured: false }));
    expect(container.textContent).toContain("Compare your finances with people your age");
    expect(container.textContent).toContain("Open the full report to set this up.");
    expect(container.querySelector("button")).toBeNull();
  });

  it("says nothing can be compared when the report has no card for the metric", () => {
    card("comparison_debt", ctx({ comparisons: report([]) }));
    expect(container.textContent).toContain("Nothing can be compared yet.");
  });

  it("shows money as real text", () => {
    card("comparison_income", ctx({ comparisons: report([view("income")]) }));
    expect(q("[data-cmp-you]")).toBe("$120,000");
    expect(q("[data-cmp-peer]")).toBe("$105,000");
  });
});
