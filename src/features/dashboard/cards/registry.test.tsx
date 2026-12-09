// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async (cmd: string) => (cmd === "get_current_generation" ? 1 : null)) }));

import { DashboardView } from "../DashboardView";
import { CARD_REGISTRY } from "./registry";
import type { CardModule } from "./types";
import type { FixedWidgetId, WidgetId } from "../../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Props = ComponentProps<typeof DashboardView>;

function props(over: Partial<Props> = {}): Props {
  return {
    accounts: [],
    netWorthHistory: [],
    accountContributionDeltas: [],
    spendingThisMonth: [],
    report: null,
    recurring: [],
    recurringMatches: [],
    monthReviewOffer: null,
    onOpenMonthReview: vi.fn(),
    transactions: [],
    budgetAlerts: [],
    insights: [],
    avgMonthlySpend: "2000.00",
    assetsTotal: 0,
    assets: [],
    holdings: [],
    familyMembers: [],
    buckets: [],
    categories: [],
    categoryIconMap: {},
    topCategoriesData: null,
    layoutWidgets: ["income_summary"],
    cardWidths: {},
    onSetLayout: vi.fn(),
    onSetLayoutWidgets: vi.fn(),
    onOpenAddWidget: vi.fn(),
    onOpenTransactions: vi.fn(),
    onOpenRecurring: vi.fn(),
    onOpenBudget: vi.fn(),
    onOpenCashFlow: vi.fn(),
    onOpenInvestments: vi.fn(),
    onOpenReports: vi.fn(),
    onOpenAccounts: vi.fn(),
    onOpenBuckets: vi.fn(),
    onOpenUncategorized: vi.fn(),
    safeToSpendForecast: null,
    safeToSpendEnabled: false,
    onAddTransaction: vi.fn(),
    onAddAccount: vi.fn(),
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;
const added: FixedWidgetId[] = [];

function register(id: FixedWidgetId, over: Partial<CardModule> = {}) {
  CARD_REGISTRY[id] = {
    id,
    render: (_ctx, detail) => <div>Stub {id} at {detail}</div>,
    target: (ctx) => ({ page: "reports", tab: "income", preset: ctx.reportsPreset }),
    ...over,
  };
  added.push(id);
}

beforeEach(() => {
  localStorage.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  for (const id of added.splice(0)) delete CARD_REGISTRY[id];
});

async function render(p: Props) {
  await act(async () => {
    root.render(<DashboardView {...p} />);
  });
}

const links = () => [...container.querySelectorAll<HTMLElement>(".clickable-row")].filter((el) => el.textContent?.includes("Open full report"));

describe("Dashboard card registry (VS-118)", () => {
  it("draws a registered card with exactly one Open full report link, and the link opens the module's target", async () => {
    register("income_summary");
    const onOpenReport = vi.fn();
    await render(props({ reportsPreset: "last_12", onOpenReport }));
    expect(container.textContent).toContain("Stub income_summary at summary");
    expect(links()).toHaveLength(1);
    expect(links()[0].title).toBe("Open the full report");
    act(() => links()[0].click());
    expect(onOpenReport).toHaveBeenCalledWith({ page: "reports", tab: "income", preset: "last_12" });
  });

  it("defaults the preset to last_6 and a missing onOpenReport to a no-op", async () => {
    register("income_summary");
    await render(props());
    expect(() => act(() => links()[0].click())).not.toThrow();
  });

  it("passes the report data and amount formatter into the context", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props({ reportSnapshotLoading: true }));
    expect(seen).toMatchObject({ reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: true, comparisons: null });
    expect(seen!.formatAmount("12.5")).toContain("12.50");
  });

  it("passes the failed flags into the context, false by default", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props());
    expect(seen).toMatchObject({ reportSnapshotFailed: false, comparisonsFailed: false });
    await render(props({ reportSnapshotFailed: true, comparisonsFailed: true }));
    expect(seen).toMatchObject({ reportSnapshotFailed: true, comparisonsFailed: true });
  });

  it("passes whether comparisons are set up into the context, null until read", async () => {
    let seen: Parameters<CardModule["render"]>[0] | null = null;
    register("income_summary", { render: (ctx) => { seen = ctx; return <div className="card">x</div>; } });
    await render(props());
    expect(seen).toMatchObject({ comparisonsConfigured: null });
    await render(props({ comparisonsConfigured: false }));
    expect(seen).toMatchObject({ comparisonsConfigured: false });
    await render(props({ comparisonsConfigured: true }));
    expect(seen).toMatchObject({ comparisonsConfigured: true });
  });

  it("renders nothing, and does not crash, for an id with no content and no module", async () => {
    await render(props());
    expect(container.textContent).not.toContain("Stub");
    expect(links()).toHaveLength(0);
  });

  it("gives a card with a detail setting Full only when saved as full, and a card without one always Summary", async () => {
    register("income_flow");
    register("income_summary");
    const layoutWidgets: WidgetId[] = ["income_flow", "income_summary"];
    await render(props({ layoutWidgets, cardDetails: { income_flow: "full", income_summary: "full" } }));
    expect(container.textContent).toContain("Stub income_flow at full");
    expect(container.textContent).toContain("Stub income_summary at summary");
    await render(props({ layoutWidgets, cardDetails: {} }));
    expect(container.textContent).toContain("Stub income_flow at summary");
  });
});
