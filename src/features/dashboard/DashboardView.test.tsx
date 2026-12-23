// @vitest-environment jsdom
//
// Dashboard order (UI review s6): the page's actions sit in the title row, "Ask the Vault" stays big
// and directly under the title (owner decision: it is NOT shrunk or moved), Customize is chosen from
// the Layout menu, and the Runway ring says what it is measuring against.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useDragDropManager } from "@dnd-kit/react";

const invokeMock = vi.hoisted(() =>
  vi.fn(async (cmd: string) => {
    if (cmd === "get_current_generation") return 1;
    return null;
  }),
);
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
const askContextMock = vi.hoisted(() => vi.fn());
vi.mock("../../AskVaultCard", async importOriginal => {
  const actual = await importOriginal<typeof import("../../AskVaultCard")>();
  return { ...actual, AskVaultCard: (p: ComponentProps<typeof actual.AskVaultCard>) => {
    askContextMock(p.getContext());
    return <actual.AskVaultCard {...p} />;
  } };
});

// Hands the test the real drag manager, so a drag can be started, hovered and stopped through the real library.
const dragManager = vi.hoisted(() => ({ current: null as null | { actions: { start: (a: unknown) => unknown; setDropTarget: (id: string | null) => unknown; stop: (a?: unknown) => unknown } } }));
vi.mock("./DashboardSortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./DashboardSortable")>();
  function Grab() {
    dragManager.current = useDragDropManager() as never;
    return null;
  }
  return {
    ...actual,
    DashboardSortable: (p: ComponentProps<typeof actual.DashboardSortable>) => (
      <actual.DashboardSortable {...p}>
        {(drawn) => (
          <>
            <Grab />
            {p.children(drawn)}
          </>
        )}
      </actual.DashboardSortable>
    ),
  };
});

import { DashboardView } from "./DashboardView";
import { installDragStubs, stubCardRects, stubWindowWidth } from "../../testSupport/dragJsdomStubs";
import { startPrivacyMask } from "../../shared/lib/privacy";
import * as vendor from "../../askVault/common/vendor";
import { DEFAULT_LAYOUT, LAYOUT_PRESETS, WIDGET_CATALOG, type WidgetId } from "../../shared/lib/dashboardLayout";
import type { Account, Recurring, Transaction } from "../../shared/lib/types";
import { formatAmount, formatDisplayDate } from "../../shared/lib/format";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function account(over: Partial<Account>): Account {
  return {
    id: 1,
    name: "Everyday checking",
    account_type: "checking",
    starting_balance: "4000.00",
    current_balance: "4000.00",
    institution: null,
    mask: null,
    interest_rate: null,
    excluded_from_debt_payoff: false,
    member_id: null,
    member_name: null,
    checkpoint_date: null,
    icon_key: null,
    import_flip_signs: null, hidden: false,
    ...over,
  };
}

type Props = ComponentProps<typeof DashboardView>;

function investmentData(holdings: Props["holdings"]): NonNullable<Props["investmentCards"]> {
  return {
    holdings, history: [], targets: [], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
    livePrices: null, moneyPutIn: null, moneyPutInFailed: false,
  };
}

function props(over: Partial<Props> = {}): Props {
  return {
    accounts: [account({})],
    netWorthHistory: [],
    accountContributionDeltas: [],
    spendingThisMonth: [],
    report: null,
    recurring: [],
    recurringMatches: [],
    recurringTotals: { monthly_expense: "0.00", monthly_income: "0.00", annual_expense: "0.00", annual_income: "0.00" },
    monthReviewOffer: { year: 2026, month: 8, label: "August 2026" },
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
    layoutWidgets: [...DEFAULT_LAYOUT],
    cardWidths: {},
    onSetLayout: vi.fn(),
    onSetLayoutWidgets: vi.fn(),
    onOpenAddWidget: vi.fn(),
    onOpenTransactions: vi.fn(),
    onOpenRecurring: vi.fn(),
    onOpenBudget: vi.fn(),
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
  vi.restoreAllMocks();
});

async function render(p: Props) {
  await act(async () => {
    root.render(<DashboardView {...p} />);
  });
}

const layoutTrigger = () => container.querySelector<HTMLButtonElement>(".layout-select-toggle")!;
const firstWidget = () => {
  const first = container.querySelector(".page-top")!.nextElementSibling!;
  return first.matches(".checklist-card") ? first.nextElementSibling! : first;
};

it("puts the next setup task first and advances only when the profile data changes", async () => {
  const fresh = props({ accounts: [] });
  await render(fresh);
  const card = container.querySelector(".checklist-card")!;
  const next = () => card.querySelector<HTMLButtonElement>('[aria-current="step"]')!;
  expect(container.querySelector(".page-top")!.nextElementSibling).toBe(card);
  expect(next().textContent).toContain("Add an account");
  act(() => next().click());
  expect(fresh.onAddAccount).toHaveBeenCalledTimes(1);
  expect(next().textContent).toContain("Add an account");

  await render({ ...fresh, accounts: [account({})] });
  expect(next().textContent).toContain("Import or add transactions");
  act(() => next().click());
  expect(fresh.onOpenTransactions).toHaveBeenCalledTimes(1);

  const withTransaction = {
    ...fresh, accounts: [account({})],
    transactions: [{
      id: 1, transfer_counterpart_id: null, date: "2026-11-01", description: "Groceries", amount: "-10.00",
      category: "Groceries", category_source: "user" as const, confidence: null, account_id: 1, account_name: "Everyday checking",
      applied_to_debt: null, principal_amount: null, split_count: 0, tags: [], member_id: null, member_name: null,
      notes: null, excluded_from_budget: false,
    }],
  };
  await render(withTransaction);
  expect(next().textContent).toContain("Set up your budget");
  act(() => next().click());
  expect(fresh.onOpenBudget).toHaveBeenCalledTimes(1);
  expect(next().textContent).toContain("Set up your budget");
  await render({ ...withTransaction, report: {
    total_saved: "0", income_total: "0", month_label: "November 2026",
    budget_actuals: [{ category: "Groceries", budget_group: "flexible", budgeted: "100.00", actual: "10.00", cap_enabled: false, rollover: "0", rollover_enabled: false }],
  } });
  expect(container.querySelector(".checklist-card, .checklist-resume")).toBeNull();
  expect(container.querySelector(".page-top")!.nextElementSibling?.classList.contains("ledger-qa-card")).toBe(true);
});

it("a profile with no accounts always shows the full Get started card, even when it was dismissed elsewhere (DASH-2)", async () => {
  localStorage.setItem("meadow-checklist-dismissed", "1");
  await render(props({ accounts: [] }));
  expect(container.querySelector(".checklist-card")).not.toBeNull();
  expect(container.querySelector(".checklist-resume")).toBeNull();
  // Nothing to dismiss yet: the card stays until there is an account, and the stored flag is left alone.
  expect(container.querySelector('[aria-label="Dismiss checklist"]')).toBeNull();
  expect(localStorage.getItem("meadow-checklist-dismissed")).toBe("1");
});

it("a dismissed checklist shows only Resume setup once the profile has accounts (DASH-2)", async () => {
  localStorage.setItem("meadow-checklist-dismissed", "1");
  await render(props({ accounts: [account({})] }));
  expect(container.querySelector(".checklist-card")).toBeNull();
  expect([...container.querySelectorAll(".checklist-resume button")].map((b) => b.textContent)).toEqual(["Resume setup"]);
});

it("allows an incomplete setup checklist to be dismissed and reopened", async () => {
  await render(props({ accounts: [account({})] }));
  const card = container.querySelector(".checklist-card")!;
  act(() => card.querySelector<HTMLButtonElement>('[aria-label="Dismiss checklist"]')!.click());
  expect(container.querySelector(".checklist-card")).toBeNull();
  const resume = [...container.querySelectorAll("button")].find(btn => btn.textContent === "Resume setup")!;
  expect(document.activeElement).toBe(resume);
  act(() => resume.click());
  expect(container.querySelector(".checklist-card [aria-current=step]")).toBe(document.activeElement);
  expect(localStorage.getItem("meadow-checklist-dismissed")).toBeNull();
});

it("editing current property value changes the net-worth headline without rewriting historical trend amounts", async () => {
  const history = [
    { month_label: "Sep 2026", as_of: "2026-09-30", value: "1000.00", cash: "1000.00", debt: "0.00", investments: "0.00" },
    { month_label: "Oct 2026", as_of: "2026-10-27", value: "1100.00", cash: "1100.00", debt: "0.00", investments: "0.00" },
  ];
  const base = props({ netWorthHistory: history, assetsTotal: 100, layoutWidgets: ["stat_net_worth", "net_worth_trend"] });
  await render(base);
  const axes = () => [...container.querySelectorAll('[data-widget-id="net_worth_trend"] .axis-label')].map(e => e.textContent);
  const before = axes();
  expect(before.length).toBeGreaterThan(0);
  expect(container.querySelector('[data-widget-id="stat_net_worth"] .stat-value')?.textContent).toBe("$1,200.00");
  await render({ ...base, assetsTotal: 250 });
  expect(container.querySelector('[data-widget-id="stat_net_worth"] .stat-value')?.textContent).toBe("$1,350.00");
  expect(axes()).toEqual(before);
  expect(container.textContent).toContain("does not include property and valuables");
});

// VS-60: a figure too wide for its tile wrapped mid-number ("-$9,999,999,00" / "2.99"). It may now break only after a
// thousands comma, so no digit group is ever split; the text itself is unchanged.
it("lets a very large tile figure break only after a thousands comma", async () => {
  const history = [{ month_label: "Oct 2026", as_of: "2026-10-27", value: "-9999999002.99", cash: "-9999999002.99", debt: "0.00", investments: "0.00" }];
  await render(props({ netWorthHistory: history, layoutWidgets: ["stat_net_worth"] }));
  const value = container.querySelector('[data-widget-id="stat_net_worth"] .stat-value')!;
  expect(value.textContent).toBe("-$9,999,999,002.99");
  expect(value.querySelectorAll("wbr")).toHaveLength(3);
  for (const wbr of value.querySelectorAll("wbr")) expect(wbr.previousSibling?.textContent).toBe(",");
});

// Hide amounts masks one text node at a time, so a tile figure split around its commas used to show ",678.17" unmasked.
it("hides the whole tile figure, thousands groups and cents included, while Hide amounts is on", async () => {
  const history = [{ month_label: "Oct 2026", as_of: "2026-10-27", value: "304678.17", cash: "45213.88", debt: "0.00", investments: "0.00" }];
  document.documentElement.setAttribute("data-privacy", "on");
  const stop = startPrivacyMask(document.body);
  try {
    await render(props({ netWorthHistory: history, layoutWidgets: ["stat_net_worth"] }));
    expect(container.querySelector('[data-widget-id="stat_net_worth"] .stat-value')?.textContent).toBe("••••");
    document.documentElement.removeAttribute("data-privacy");
    stop();
    await render(props({ netWorthHistory: history, layoutWidgets: ["stat_net_worth"] }));
    expect(container.querySelector('[data-widget-id="stat_net_worth"] .stat-value')?.textContent).toBe("$304,678.17");
  } finally {
    document.documentElement.removeAttribute("data-privacy");
    stop();
  }
});

// VS-34: with no net-worth history yet, the Net worth trend card drew an empty chart whose axis read "$NaN".
it("says the net worth trend fills in over time when there is no history yet, never $NaN", async () => {
  await render(props({ netWorthHistory: [], layoutWidgets: ["stat_net_worth", "net_worth_trend"] }));
  const card = container.querySelector('[data-widget-id="net_worth_trend"] .card')!;
  expect(card.textContent).not.toMatch(/NaN/);
  expect(card.textContent).toContain("Your net worth trend fills in as the months go by.");
  expect(card.textContent).not.toContain("over this period");
  expect(card.querySelector("svg")).toBeNull();
});

// VS-113: a new profile gets a history of zeros, not an empty one, and drew a flat $0 line with "▲ $0".
it.each([
  ["every month is zero", [account({})], ["0.00", "0.00"]],
  ["there are no accounts", [], ["10.00", "20.00"]],
])("treats the net worth trend as empty when %s", async (_case, accounts, values) => {
  const netWorthHistory = values.map((value, i) => ({ month_label: `M${i}`, as_of: "2026-10-27", value, cash: value, debt: "0.00", investments: "0.00" }));
  await render(props({ accounts, netWorthHistory, layoutWidgets: ["net_worth_trend"] }));
  const card = container.querySelector('[data-widget-id="net_worth_trend"] .card')!;
  expect(card.textContent).toContain("Your net worth trend fills in as the months go by.");
  expect(card.textContent).not.toContain("over this period");
  expect(card.querySelector("svg")).toBeNull();
});

it("Task7: waits for the current roster preparation and ignores a cancelled earlier roster", async()=>{
  const pending:{signal:AbortSignal;resolve:(ready:boolean)=>void}[]=[];
  vi.spyOn(vendor,"prepareVendors").mockImplementation((_names,signal)=>new Promise(resolve=>pending.push({signal,resolve})));
  const first=props();await render(first);expect(pending).toHaveLength(1);
  const input=container.querySelector<HTMLInputElement>('.ledger-qa-card input')!;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"Costco last month");input.dispatchEvent(new Event("input",{bubbles:true}));});
  const ask=()=>container.querySelector<HTMLButtonElement>('.ledger-qa-card button[type="submit"]')!;
  expect(ask().disabled).toBe(true);
  await render({...first,transactions:[...first.transactions]});expect(pending).toHaveLength(2);expect(pending[0].signal.aborted).toBe(true);
  await act(async()=>{pending[0].resolve(true);await Promise.resolve();});expect(ask().disabled).toBe(true);expect(input.value).toBe("Costco last month");
  await act(async()=>{pending[1].resolve(true);await Promise.resolve();});expect(ask().disabled).toBe(false);expect(input.value).toBe("Costco last month");
  vi.restoreAllMocks();
});
const menuLabels = () => [...container.querySelectorAll("[role='menuitemradio']")].map((b) => b.textContent?.replace("✓", "").trim());
function chooseLayoutOption(label: string) {
  act(() => layoutTrigger().click());
  const item = [...container.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")].find(
    (b) => b.textContent?.replace("✓", "").trim() === label,
  );
  if (!item) throw new Error(`no Layout option "${label}" (have: ${menuLabels().join(", ")})`);
  act(() => item.click());
}
installDragStubs();
const widgetOrder = () => [...container.querySelectorAll<HTMLElement>("[data-widget-id]")].map((el) => el.dataset.widgetId);

describe("Dashboard header", () => {
  it("supplies member IDs and names to the M2 parser while keeping legacy member names", async () => {
    const familyMembers = [{ id: 7, name: "Sam" }, { id: 8, name: "Robin" }];
    await render(props({ familyMembers }));
    expect(askContextMock.mock.lastCall?.[0]).toMatchObject({ familyMembers, members: ["Sam", "Robin"] });
  });
  describe("Ask context investment accounts (M5 A1)", () => {
    const mixed = [
      account({ id: 1, name: "Everyday checking", account_type: "checking" }), account({ id: 2, name: "Roth IRA", account_type: "investment", institution: "Fidelity", mask: "1234", current_balance: "9999.00" }),
      account({ id: 3, name: "Card", account_type: "credit" }), account({ id: 4, name: "Brokerage", account_type: "investment" }), account({ id: 5, name: "Rental", account_type: "other" }),
    ];
    it("lists only investment-type accounts, with ids and names and nothing else", async () => {
      await render(props({ accounts: mixed }));
      const context = askContextMock.mock.lastCall?.[0] as { investmentAccounts?: unknown; accounts: unknown };
      expect(context.investmentAccounts).toStrictEqual([{ id: 2, name: "Roth IRA" }, { id: 4, name: "Brokerage" }]);
      expect(context.accounts).toHaveLength(5);
    });
    it("is an empty list, not missing, when there are no investment accounts", async () => {
      await render(props({ accounts: [account({})] }));
      expect((askContextMock.mock.lastCall?.[0] as { investmentAccounts?: unknown }).investmentAccounts).toStrictEqual([]);
    });
  });
  it("keeps Ask the Vault as the full card directly under the title row (owner rule)", async () => {
    await render(props());

    const pageTop = container.querySelector(".page-top")!;
    const next = firstWidget();
    expect(next.classList.contains("ledger-qa-card")).toBe(true);
    expect(next.classList.contains("card")).toBe(true);
    expect(next.textContent).toContain("Ask the Vault");
    expect(next.querySelector("form input")).not.toBeNull();
    expect(next.querySelector("button[type='submit']")?.textContent).toBe("Ask");
    // Not shrunk into the title row.
    expect(pageTop.querySelector(".ledger-qa-card")).toBeNull();
  });

  it("puts the page's actions in the title row, in the same order", async () => {
    const p = props();
    await render(p);

    expect(container.querySelector(".quick-actions")).toBeNull();
    const actions = container.querySelector(".page-top > .page-actions")!;
    expect([...actions.querySelectorAll("button")].map((b) => b.textContent?.trim())).toEqual([
      "+ Add transaction",
      "+ Add account",
      "Set budget",
      "Update goals",
    ]);
    act(() => actions.querySelector<HTMLButtonElement>("button")!.click());
    expect(p.onAddTransaction).toHaveBeenCalledTimes(1);
  });
});

describe("Safe to spend beside Ask the Vault (VS-149, owner decision: follow the demo)", () => {
  const forecast = { uses_recurring: false, start_balance: "1000.00", points: [], events: [], daily_baseline: "0", enough_history: true };
  const SAFE_FIRST: WidgetId[] = ["safe_to_spend", "stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "needs_a_look"];
  const SAFE_NOT_FIRST: WidgetId[] = ["stat_net_worth", "safe_to_spend", "needs_a_look"];
  const hero = () => container.querySelector<HTMLElement>(".dashboard-hero-row");

  it("puts Safe to spend and Ask the Vault in one top row when Safe to spend is on and first", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_FIRST }));
    const row = hero()!;
    expect(row).not.toBeNull();
    expect(row.querySelector('[data-widget-id="safe_to_spend"]')).not.toBeNull();
    expect(row.querySelector(".ledger-qa-card")).not.toBeNull();
    // Safe to spend comes first in reading order, Ask the Vault beside it, then the stat tiles below.
    expect(row.firstElementChild!.getAttribute("data-widget-id")).toBe("safe_to_spend");
    expect(row.compareDocumentPosition(container.querySelector(".dashboard-grid")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Ask the Vault is no longer a separate card under the title row, and Safe to spend is not drawn twice.
    expect(container.querySelector(".page-top")!.nextElementSibling).not.toBe(container.querySelector(".ledger-qa-card"));
    expect(container.querySelectorAll('[data-widget-id="safe_to_spend"]')).toHaveLength(1);
    expect(container.querySelectorAll(".ledger-qa-card")).toHaveLength(1);
  });

  it("puts the Layout menu above the top row, as in the demo", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_FIRST }));
    const toolbar = container.querySelector(".dashboard-toolbar")!;
    expect(toolbar.compareDocumentPosition(hero()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(firstWidget()).toBe(toolbar);
  });

  it("keeps Ask the Vault a full card under the title when Safe to spend is on but not first", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_NOT_FIRST }));
    expect(hero()).toBeNull();
    expect(firstWidget().classList.contains("ledger-qa-card")).toBe(true);
  });

  it("keeps Ask the Vault a full card under the title when Safe to spend is off, even if it is first in the layout", async () => {
    await render(props({ safeToSpendEnabled: false, layoutWidgets: SAFE_FIRST }));
    expect(hero()).toBeNull();
    expect(container.querySelector('[data-widget-id="safe_to_spend"]')).toBeNull();
    expect(firstWidget().classList.contains("ledger-qa-card")).toBe(true);
  });

  it("keeps Ask the Vault a full card when there is no forecast to show yet", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: null, layoutWidgets: SAFE_FIRST }));
    expect(hero()).toBeNull();
    expect(firstWidget().classList.contains("ledger-qa-card")).toBe(true);
  });

  it("still gives Safe to spend its Customize controls, with Move up disabled because it is first", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_FIRST }));
    chooseLayoutOption("Customize");
    const controls = hero()!.querySelector('[data-widget-id="safe_to_spend"] .dashboard-widget-controls')!;
    expect(controls).not.toBeNull();
    expect(controls.querySelector<HTMLButtonElement>('button[aria-label="Move up"]')!.disabled).toBe(true);
    expect(controls.querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!.disabled).toBe(false);
  });
});

describe("Customize arrows step over a hidden Safe to spend (VS-149)", () => {
  const control = (id: string, label: string) =>
    container.querySelector<HTMLButtonElement>(`[data-widget-id="${id}"] .dashboard-widget-controls button[aria-label="${label}"]`)!;

  it("with Safe to spend off, the first visible tile cannot move up (the hidden widget is first in the default layout)", async () => {
    const p = props({ safeToSpendEnabled: false });
    await render(p);
    chooseLayoutOption("Customize");
    expect(control("stat_net_worth", "Move up").disabled).toBe(true);
    act(() => control("stat_net_worth", "Move up").click());
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
  });

  it("moves past a hidden Safe to spend to the next visible widget, leaving the hidden one where it is", async () => {
    const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway"];
    const p = props({ safeToSpendEnabled: false, layoutWidgets: layout });
    await render(p);
    chooseLayoutOption("Customize");
    expect(control("runway", "Move up").disabled).toBe(false);
    act(() => control("runway", "Move up").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["runway", "safe_to_spend", "stat_net_worth"]);
  });

  it("with Safe to spend on, the first tile can still move up past it as before", async () => {
    const forecast = { uses_recurring: false, start_balance: "1000.00", points: [], events: [], daily_baseline: "0", enough_history: true };
    const layout: WidgetId[] = ["safe_to_spend", "stat_net_worth", "runway"];
    const p = props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: layout });
    await render(p);
    chooseLayoutOption("Customize");
    act(() => control("stat_net_worth", "Move up").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "safe_to_spend", "runway"]);
  });

  it("the last visible widget cannot move down when only a hidden Safe to spend follows it", async () => {
    const layout: WidgetId[] = ["stat_net_worth", "runway", "safe_to_spend"];
    await render(props({ safeToSpendEnabled: false, layoutWidgets: layout }));
    chooseLayoutOption("Customize");
    expect(control("runway", "Move down").disabled).toBe(true);
  });
});

describe("Layout menu", () => {
  it('reads "Layout: Default" and lists the presets, then Customize', async () => {
    await render(props());

    expect(layoutTrigger().textContent).toBe("Layout: Default▾");
    act(() => layoutTrigger().click());
    expect(menuLabels()).toEqual(["Default", "Bills Focus", "Investor Focus", "Customize"]);
  });

  it("shows a Done button beside + Add widget only while customizing, and it ends customizing", async () => {
    const p = props();
    await render(p);
    const toolbarButtons = () => [...container.querySelectorAll(".dashboard-toolbar > button")].map((b) => b.textContent?.trim());
    expect(toolbarButtons()).not.toContain("Done");

    chooseLayoutOption("Customize");
    expect(toolbarButtons().slice(-2)).toEqual(["+ Add widget", "Done"]);

    act(() => container.querySelector<HTMLButtonElement>(".dashboard-toolbar > button[data-customize-done]")!.click());
    expect(container.querySelectorAll(".dashboard-widget-controls")).toHaveLength(0);
    expect(toolbarButtons()).not.toContain("Done");
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    // The menu offers Customize again.
    act(() => layoutTrigger().click());
    expect(menuLabels().at(-1)).toBe("Customize");
  });

  it("has no separate Customize button", async () => {
    await render(props());

    const buttons = [...container.querySelectorAll(".dashboard-toolbar > button")].map((b) => b.textContent?.trim());
    expect(buttons).not.toContain("Customize");
    expect(buttons).not.toContain("Done");
  });

  it("Customize turns on customizing without changing the layout, and Done customizing turns it off", async () => {
    const p = props();
    await render(p);

    chooseLayoutOption("Customize");
    expect(container.querySelectorAll(".dashboard-widget-controls").length).toBeGreaterThan(0);
    expect(container.querySelector(".dashboard-toolbar")?.textContent).toContain("+ Add widget");
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    // The menu still shows which layout is in use.
    expect(layoutTrigger().textContent).toBe("Layout: Default▾");

    chooseLayoutOption("Done customizing");
    expect(container.querySelectorAll(".dashboard-widget-controls")).toHaveLength(0);
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
  });

  it("choosing a preset still switches the layout", async () => {
    const p = props();
    await render(p);

    chooseLayoutOption("Bills Focus");

    expect(p.onSetLayout).toHaveBeenCalledTimes(1);
    expect(p.onSetLayout).toHaveBeenCalledWith(LAYOUT_PRESETS.bills_focus, {});
  });

  it("says how to add cards back when the layout has none", async () => {
    await render(props({ layoutWidgets: [] }));

    expect(container.querySelector("[data-empty-dashboard]")?.textContent).toBe("Your Dashboard has no cards. Open the Layout menu and choose Customize, then + Add widget, or choose Default.");
    await render(props());
    expect(container.querySelector("[data-empty-dashboard]")).toBeNull();
  });

  it("Investor Focus comes with a half-width Net worth trend, beside Spending", async () => {
    const p = props();
    await render(p);

    chooseLayoutOption("Investor Focus");

    expect(p.onSetLayout).toHaveBeenCalledWith(LAYOUT_PRESETS.investor_focus, { net_worth_trend: 6 });
  });

  it("keeps Custom (unsaved) and + Save as for an edited layout", async () => {
    const edited: WidgetId[] = DEFAULT_LAYOUT.filter((id) => id !== "runway");
    await render(props({ layoutWidgets: edited }));

    expect(layoutTrigger().textContent).toBe("Layout: Custom (unsaved)▾");
    expect(container.querySelector(".dashboard-toolbar")?.textContent).toContain("+ Save as");
    act(() => layoutTrigger().click());
    expect(menuLabels()).toEqual(["Default", "Bills Focus", "Investor Focus", "Custom (unsaved)", "Customize"]);
  });
});

describe("Dashboard order and tiles", () => {
  it("shows the money tiles, then To do, then Runway, in the default layout", async () => {
    await render(props());

    const order = widgetOrder();
    expect(order.slice(0, 4)).toEqual(["stat_net_worth", "stat_cash", "stat_debt", "stat_investments"]);
    expect(order.indexOf("needs_a_look")).toBeLessThan(order.indexOf("runway"));
    const todo = container.querySelector('[data-widget-id="needs_a_look"]')!;
    const runway = container.querySelector('[data-widget-id="runway"]')!;
    expect(todo.textContent).toContain("To do");
    expect(todo.compareDocumentPosition(runway) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lays the stat tiles out in the Dashboard's grid, a quarter each", async () => {
    await render(props());

    expect(container.querySelectorAll('.dashboard-grid > [data-card-width="3"] > .stat-hero')).toHaveLength(4);
  });

  it("gives the Savings goals card its own place at the end of the default layout (VS-31 F6)", async () => {
    await render(props());

    expect(widgetOrder().slice(-2)).toEqual(["recent_transactions", "goals_overview"]);
  });
});

describe("Runway ring", () => {
  it("says what the ring measures against, in words and for screen readers", async () => {
    await render(props());

    const card = container.querySelector(".runway-card")!;
    expect(card.querySelector(".runway-goal")?.textContent).toBe("Goal: 6 months");
    const ring = card.querySelector("svg")!;
    expect(ring.getAttribute("role")).toBe("img");
    expect(ring.getAttribute("aria-label")).toBe("2.0 months of a 6-month goal");
  });
});

// s4: red only for what needs you. Owing money is not by itself a problem, so the Debt amount
// and its tile stay neutral; only its change line is coloured. The budget banner names categories.
describe("Dashboard budget card colours", () => {
  const line = (category: string, budget_group: string, budgeted: string, actual: string) => ({
    category, budget_group, budgeted, actual, cap_enabled: false, rollover: "0", rollover_enabled: false,
  });
  const fill = (group: string) => container.querySelector<HTMLElement>(`[data-dashboard-budget-group="${group}"] .progress-fill`)!;

  afterEach(() => vi.useRealTimers());

  it("uses the Budget page's rule: income still arriving early in the month is neutral, not red", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 9, 6));
    const report = {
      total_saved: "0",
      income_total: "4100.00",
      month_label: "October 2026",
      budget_actuals: [line("Income", "income", "8200.00", "4100.00"), line("Mortgage", "fixed", "300.00", "400.00"), line("Dining", "flexible", "300.00", "48.40")],
    };
    await render(props({ report }));
    expect(fill("income").className).toBe("progress-fill neutral");
    expect(fill("income").style.background).toBe("");
    expect(fill("fixed").className).toBe("progress-fill over");
    expect(fill("flexible").className).toBe("progress-fill");
  });
});

describe("To do rows say what to do next", () => {
  it("shows the action beside each item and still opens the same screen when clicked", async () => {
    const uncategorized = { id: 1, account_id: 1, date: "2026-08-01", description: "Mystery", amount: "-5.00", category: null, transfer_counterpart_id: null, account_name: "Everyday checking" } as unknown as Transaction;
    const p = props({ transactions: [uncategorized], layoutWidgets: ["needs_a_look"] });
    await render(p);
    const row = [...container.querySelectorAll<HTMLButtonElement>(".todo-row")].find((r) => r.textContent?.includes("a category"))!;
    expect(row.querySelector(".todo-action")!.textContent).toBe("Sort them");
    // Another row (the month review offer) gets its own action.
    expect(container.querySelectorAll(".todo-action").length).toBe(container.querySelectorAll(".todo-row").length);
    expect(row.textContent).toContain("1 transaction needs a category");
    act(() => row.click());
    expect(p.onOpenUncategorized).toHaveBeenCalled();
  });

  it("Check accounts opens the idle-only Accounts list when the app offers one, and plain Accounts otherwise", async () => {
    const quiet = { id: 1, name: "Everyday checking", account_type: "checking" } as unknown as ComponentProps<typeof DashboardView>["accounts"][number];
    const old = { id: 1, account_id: 1, date: "2020-01-01", description: "Old", amount: "-5.00", category: "Groceries", transfer_counterpart_id: null, account_name: "Everyday checking" } as unknown as Transaction;
    const row = () => [...container.querySelectorAll<HTMLButtonElement>(".todo-row")].find((r) => r.textContent?.includes("no activity"))!;
    const withIdle = props({ transactions: [old], accounts: [quiet], layoutWidgets: ["needs_a_look"], onOpenIdleAccounts: vi.fn() });
    await render(withIdle);
    act(() => row().click());
    expect(withIdle.onOpenIdleAccounts).toHaveBeenCalledTimes(1);
    expect(withIdle.onOpenAccounts).not.toHaveBeenCalled();
    const plain = props({ transactions: [old], accounts: [quiet], layoutWidgets: ["needs_a_look"] });
    await render(plain);
    act(() => row().click());
    expect(plain.onOpenAccounts).toHaveBeenCalledTimes(1);
  });
});

describe("Customize layout: drag handle, drop marker and spoken moves", () => {
  const ORDER: WidgetId[] = ["stat_net_worth", "stat_cash", "runway", "net_worth_trend"];
  const item = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
  const status = () => container.querySelector<HTMLElement>("[data-layout-announcer]");
  const gripsIn = (el: Element) => el.querySelectorAll(".dashboard-widget-grip");
  const pointer = (el: EventTarget, type: string, x: number, y: number) =>
    act(() => {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    });

  it("(a) gives every card exactly one grip button while customizing, and no card is draggable", async () => {
    await render(props({ layoutWidgets: ORDER }));
    chooseLayoutOption("Customize");
    expect(container.querySelectorAll(".dashboard-widget-grip").length).toBe(ORDER.length);
    for (const id of ORDER) {
      expect(gripsIn(item(id))).toHaveLength(1);
      expect(gripsIn(item(id))[0].tagName).toBe("BUTTON");
      expect(item(id).getAttribute("draggable")).not.toBe("true");
    }
    expect(container.querySelectorAll('[draggable="true"]')).toHaveLength(0);
  });

  it("(b) shows no grips and no draggable cards outside Customize", async () => {
    await render(props({ layoutWidgets: ORDER }));
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(0);
    expect(container.querySelectorAll('[draggable="true"]')).toHaveLength(0);
  });

  it("(c) an arrow saves once and says where the card went", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    expect(status()!.textContent).toBe("");
    const down = item("stat_cash").querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!;
    act(() => down.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "runway", "stat_cash", "net_worth_trend"]);
    expect(status()!.textContent).toBe("Moved Cash to position 3 of 4.");
  });

  it("(c2) the same spoken message twice in a row still changes the live region (D-029)", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    const down = () => item("stat_cash").querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!;
    act(() => down().click());
    expect(status()!.textContent).toBe("Moved Cash to position 3 of 4.");
    const region = status()!;
    let mutations = 0;
    const observer = new MutationObserver((records) => {
      mutations += records.length;
    });
    observer.observe(region, { subtree: true, childList: true, characterData: true });
    act(() => down().click());
    mutations += observer.takeRecords().length;
    observer.disconnect();
    expect(status()).toBe(region);
    expect(region.textContent).toBe("Moved Cash to position 3 of 4.");
    expect(mutations).toBeGreaterThan(0);
  });

  it("(d) with Safe to spend off, the spoken position leaves it out of both numbers", async () => {
    const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway", "net_worth_trend"];
    const p = props({ layoutWidgets: layout, safeToSpendEnabled: false });
    await render(p);
    chooseLayoutOption("Customize");
    const up = item("net_worth_trend").querySelector<HTMLButtonElement>('button[aria-label="Move up"]')!;
    act(() => up.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "safe_to_spend", "net_worth_trend", "runway"]);
    expect(status()!.textContent).toBe("Moved Net worth trend to position 2 of 3.");
    expect(item("safe_to_spend")).toBeNull();
  });

  it("(e) removing a card leaves the other cards and their grips in place", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    act(() => item("runway").querySelector<HTMLButtonElement>('button[aria-label="Remove widget"]')!.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "stat_cash", "net_worth_trend"]);
    await render({ ...p, layoutWidgets: ["stat_net_worth", "stat_cash", "net_worth_trend"] });
    expect(widgetOrder()).toEqual(["stat_net_worth", "stat_cash", "net_worth_trend"]);
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(3);
    expect(container.querySelector(".dashboard-widget-dragging")).toBeNull();
  });

  it("(f) with Hide amounts on, no grip label or spoken message carries a figure", async () => {
    document.documentElement.setAttribute("data-privacy", "on");
    const stop = startPrivacyMask(document.body);
    try {
      const layout: WidgetId[] = [...ORDER, "account:1"];
      const p = props({ layoutWidgets: layout });
      await render(p);
      chooseLayoutOption("Customize");
      // Grip labels are the card title only: no digit and no currency sign at all.
      const grips = [...container.querySelectorAll(".dashboard-widget-grip")];
      expect(grips).toHaveLength(layout.length);
      for (const g of grips) {
        const text = `${g.getAttribute("aria-label")} ${g.getAttribute("title")} ${g.textContent}`;
        expect(text).not.toMatch(/\d/);
        expect(text).not.toMatch(/[$€£¥]/);
      }
      // The spoken move names the card and counts positions. The position numbers are digits, so the rule is: no
      // currency sign and no amount-looking value (a number with a decimal part or thousands comma), and nothing
      // is left once "position N of M" is taken out.
      act(() => item("stat_cash").querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!.click());
      const said = status()!.textContent!;
      expect(said).toBe("Moved Cash to position 3 of 5.");
      expect(said).not.toMatch(/[$€£¥]/);
      expect(said).not.toMatch(/\d[\d,]*\.\d|\d,\d{3}/);
      expect(said.replace(/position \d+ of \d+/, "")).not.toMatch(/\d/);
    } finally {
      document.documentElement.removeAttribute("data-privacy");
      stop();
    }
  });

  // jsdom has no PointerEvent, so the library never starts a drag here: these two prove nothing is saved by pointer
  // events that reach the page, not that the grip starts a drag. Real mouse, touch and Esc are Task 6.
  it("pressing a button or the card body never starts a drag or saves a layout (only the grip drags)", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    const targets = [
      item("stat_cash").querySelector<HTMLElement>('button[aria-label="Move down"]')!,
      item("stat_cash").querySelector<HTMLElement>('button[aria-label="Remove widget"]')!,
      item("stat_cash"),
    ];
    for (const el of targets) {
      pointer(el, "pointerdown", 10, 10);
      pointer(document, "pointermove", 60, 10);
      pointer(document, "pointermove", 160, 10);
      expect(container.querySelector(".dashboard-widget-dragging")).toBeNull();
      pointer(document, "pointerup", 160, 10);
    }
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
  });

  // jsdom has no PointerEvent, so the library never starts a drag here: these two prove nothing is saved by pointer
  // events that reach the page, not that the grip starts a drag. Real mouse, touch and Esc are Task 6.
  it("moving a held card over others saves nothing, and Esc ends the drag still saving nothing", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    const grip = gripsIn(item("stat_net_worth"))[0];
    pointer(grip, "pointerdown", 10, 10);
    pointer(document, "pointermove", 40, 10);
    pointer(document, "pointermove", 200, 10);
    pointer(document, "pointermove", 400, 60);
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    pointer(document, "pointerup", 400, 60);
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    expect(status()!.textContent).toBe("");
  });

  // A real drag through the real library and the real Dashboard (jsdom cannot press a grip, so the drag is started
  // through the drag manager). Proves the Dashboard draws the live order, saves once on the drop, and speaks once.
  // Not proven here: that the grip is what starts it, the pointer / touch / keyboard gestures, real geometry.
  describe("a drag through the Dashboard", () => {
    const settle = () =>
      act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    async function pickUp(id: string) {
      await act(async () => {
        dragManager.current!.actions.start({ source: id, coordinates: { x: 4, y: 4 } });
      });
      await settle();
    }
    async function hoverOver(id: string | null) {
      await act(async () => {
        void dragManager.current!.actions.setDropTarget(id);
      });
      await settle();
    }
    async function letGo(canceled: boolean) {
      await act(async () => {
        dragManager.current!.actions.stop({ canceled });
      });
      await settle();
    }
    beforeEach(() => stubCardRects([...ORDER, "safe_to_spend"]));

    it("(g) draws the live order while a card is held, then saves once on the drop and says where it went", async () => {
      const live = () => document.body.querySelectorAll('[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])').length;
      const p = props({ layoutWidgets: ORDER });
      await render(p);
      const liveBefore = live();
      chooseLayoutOption("Customize");
      await settle();
      await pickUp("stat_net_worth");
      await hoverOver("net_worth_trend");
      expect(widgetOrder()).toEqual(["stat_cash", "runway", "net_worth_trend", "stat_net_worth"]);
      expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
      expect(status()!.textContent).toBe("");
      await letGo(false);
      expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
      expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_cash", "runway", "net_worth_trend", "stat_net_worth"]);
      expect(status()!.textContent).toBe("Moved Net Worth to position 4 of 4.");
      expect(live()).toBe(liveBefore + 1); // the Dashboard's own announcer, and nothing from the library
    });

    it("(h) with Safe to spend off, the drop keeps its slot and the spoken position counts visible cards only", async () => {
      const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway", "net_worth_trend"];
      const p = props({ layoutWidgets: layout, safeToSpendEnabled: false });
      await render(p);
      chooseLayoutOption("Customize");
      await settle();
      await pickUp("net_worth_trend");
      await hoverOver("stat_net_worth");
      await letGo(false);
      expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
      expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["net_worth_trend", "safe_to_spend", "stat_net_worth", "runway"]);
      expect(status()!.textContent).toBe("Moved Net worth trend to position 1 of 3.");
    });

    it("(i) Esc / cancel puts the cards back, saves nothing and says nothing", async () => {
      const p = props({ layoutWidgets: ORDER });
      await render(p);
      chooseLayoutOption("Customize");
      await settle();
      await pickUp("stat_net_worth");
      await hoverOver("net_worth_trend");
      expect(widgetOrder()).not.toEqual(ORDER);
      await letGo(true);
      expect(widgetOrder()).toEqual(ORDER);
      expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
      expect(status()!.textContent).toBe("");
    });

    it("(j) leaving Customize mid-drag ends the drag, saves nothing and keeps the Dashboard's own cards", async () => {
      const p = props({ layoutWidgets: ORDER });
      await render(p);
      chooseLayoutOption("Customize");
      await settle();
      await pickUp("stat_net_worth");
      await hoverOver("net_worth_trend");
      chooseLayoutOption("Done customizing");
      await settle();
      expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
      expect(widgetOrder()).toEqual(ORDER);
      expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(0);
    });

    // D-017: what follows the pointer is the card's title and nothing else, with Hide amounts on and off.
    describe("the drag preview is the title only (D-017)", () => {
      const overlay = () => document.body.querySelector<HTMLElement>("[data-dnd-overlay]")!;
      async function customizeWithFigures() {
        await render(props({ layoutWidgets: [...ORDER, "account:1"], assetsTotal: 1234 }));
        chooseLayoutOption("Customize");
        await settle();
      }
      async function previewOf(id: string) {
        await pickUp(id);
        const html = overlay().innerHTML;
        const text = overlay().textContent;
        await letGo(true);
        return { html, text };
      }
      it("shows the title only, with no figure, with Hide amounts off", async () => {
        await customizeWithFigures();
        const net = await previewOf("stat_net_worth");
        expect(net.html).toBe('<div class="dashboard-drag-preview">Net Worth</div>');
        const pinned = await previewOf("account:1");
        expect(pinned.html).toBe('<div class="dashboard-drag-preview">Everyday checking</div>');
      });
      it("shows the title only, with no figure, with Hide amounts on", async () => {
        document.documentElement.setAttribute("data-privacy", "on");
        const stop = startPrivacyMask(document.body);
        try {
          await customizeWithFigures();
          for (const id of ["stat_net_worth", "stat_cash", "account:1"]) {
            const shown = await previewOf(id);
            expect(shown.html).toMatch(/^<div class="dashboard-drag-preview">[^<>\d$€£¥,.]+<\/div>$/);
            expect(shown.text).not.toMatch(/[\d$€£¥]/);
          }
        } finally {
          document.documentElement.removeAttribute("data-privacy");
          stop();
        }
      });
    });

    // The list is the card rows only (D-015): letting a card go over the page title, the toolbar or Ask the Vault is
    // letting it go outside the list. The test gives the card rows a box and the title row another, far from it.
    describe("the list is the card rows only (D-015)", () => {
      const boxes = (selectorToBox: Record<string, [number, number, number, number]>) => {
        const slots = [...ORDER, "safe_to_spend"];
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
          for (const [selector, [l, t, r, b]] of Object.entries(selectorToBox)) {
            if (this.matches(selector)) return { x: l, y: t, left: l, top: t, right: r, bottom: b, width: r - l, height: b - t, toJSON() {} } as DOMRect;
          }
          const x = Math.max(slots.indexOf(this.getAttribute("data-widget-id") ?? ""), 0) * 10;
          return { x, y: 0, left: x, top: 0, right: x + 8, bottom: 8, width: 8, height: 8, toJSON() {} } as DOMRect;
        });
      };
      async function dragFrom(point: { x: number; y: number }) {
        await act(async () => {
          dragManager.current!.actions.start({ source: "stat_net_worth", coordinates: point });
        });
        await settle();
        await hoverOver("net_worth_trend");
      }
      const BOXES = { ".dashboard-card-rows": [0, 0, 100, 100], ".page-top": [250, 250, 350, 350], ".dashboard-toolbar": [250, 400, 350, 450], ".reports-view": [0, 0, 1000, 1000] } as Record<string, [number, number, number, number]>;

      it("a card let go over the page title or the toolbar saves nothing and the cards go back", async () => {
        boxes(BOXES);
        const p = props({ layoutWidgets: ORDER });
        await render(p);
        chooseLayoutOption("Customize");
        await settle();
        await dragFrom({ x: 300, y: 300 });
        expect(widgetOrder()).not.toEqual(ORDER);
        await letGo(false);
        expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
        expect(widgetOrder()).toEqual(ORDER);
        expect(status()!.textContent).toBe("");
        await dragFrom({ x: 300, y: 425 });
        await letGo(false);
        expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
        expect(widgetOrder()).toEqual(ORDER);
      });

      it("a card let go over Ask the Vault (under the title) saves nothing", async () => {
        const p = props({ layoutWidgets: ORDER });
        await render(p);
        boxes({ ...BOXES, ".ledger-qa-card": [250, 500, 350, 550] });
        chooseLayoutOption("Customize");
        await settle();
        await dragFrom({ x: 300, y: 525 });
        await letGo(false);
        expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
        expect(widgetOrder()).toEqual(ORDER);
      });

      it("a card let go inside the rows saves once", async () => {
        boxes(BOXES);
        const p = props({ layoutWidgets: ORDER });
        await render(p);
        chooseLayoutOption("Customize");
        await settle();
        await dragFrom({ x: 50, y: 50 });
        await letGo(false);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_cash", "runway", "net_worth_trend", "stat_net_worth"]);
      });
    });

    // The hero row (Safe to spend beside Ask the Vault) is drawn from the same live order as every other row (D-013),
    // so the screen follows the held card in and out of the hero slot and the saved result is what the screen showed.
    describe("with Safe to spend as the hero card (D-013)", () => {
      const forecast = { uses_recurring: false, start_balance: "1000.00", points: [], events: [], daily_baseline: "0", enough_history: true };
      const HERO: WidgetId[] = ["safe_to_spend", "stat_net_worth", "runway", "net_worth_trend"];
      const hero = () => container.querySelector<HTMLElement>(".dashboard-hero-row");
      const heroProps = () => props({ layoutWidgets: HERO, safeToSpendEnabled: true, safeToSpendForecast: forecast });
      async function customize(p: Props) {
        await render(p);
        chooseLayoutOption("Customize");
        await settle();
      }

      it("H1: hover Trend then Runway then drop saves exactly the order the screen showed", async () => {
        const p = heroProps();
        await customize(p);
        expect(hero()).not.toBeNull();
        await pickUp("safe_to_spend");
        await hoverOver("net_worth_trend");
        expect(widgetOrder()).toEqual(["stat_net_worth", "runway", "net_worth_trend", "safe_to_spend"]);
        expect(hero()).toBeNull();
        await hoverOver("runway");
        const shown = widgetOrder();
        expect(shown).toEqual(["stat_net_worth", "safe_to_spend", "runway", "net_worth_trend"]);
        expect(hero()).toBeNull();
        await letGo(false);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(shown);
      });

      it("H2: hover Runway only then drop saves exactly the order the screen showed", async () => {
        const p = heroProps();
        await customize(p);
        await pickUp("safe_to_spend");
        await hoverOver("runway");
        const shown = widgetOrder();
        expect(shown).toEqual(["stat_net_worth", "runway", "safe_to_spend", "net_worth_trend"]);
        expect(hero()).toBeNull();
        await letGo(false);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(shown);
      });

      it("H3: dragging Runway onto the hero slot changes the hero row during the drag, and the drop saves what was shown", async () => {
        const p = heroProps();
        await customize(p);
        await pickUp("runway");
        expect(hero()!.querySelector('[data-widget-id="safe_to_spend"]')).not.toBeNull();
        await hoverOver("safe_to_spend");
        const shown = widgetOrder();
        expect(shown).toEqual(["runway", "safe_to_spend", "stat_net_worth", "net_worth_trend"]);
        // Safe to spend is no longer first: the hero row is gone and Ask the Vault is back under the title.
        expect(hero()).toBeNull();
        expect(container.querySelector(".dashboard-toolbar")!.previousElementSibling!.classList.contains("ledger-qa-card")).toBe(true);
        await hoverOver("stat_net_worth");
        // Runway leaves the first slot again: Safe to spend is the hero card again, as it was and will be saved.
        expect(widgetOrder()).toEqual(["safe_to_spend", "stat_net_worth", "runway", "net_worth_trend"]);
        expect(hero()!.querySelector('[data-widget-id="safe_to_spend"]')).not.toBeNull();
        await hoverOver("safe_to_spend");
        expect(hero()).toBeNull();
        await letGo(false);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
        expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(shown);
      });

      // Ask the Vault is rebuilt when the hero row appears or disappears, so DashboardView owns its typed text, open
      // Tips panel and placeholder (VS-151 D-013).
      it("keeps what was typed into Ask the Vault when the hero row appears and disappears mid-drag", async () => {
        const p = heroProps();
        await customize(p);
        const input = () => container.querySelector<HTMLInputElement>(".ledger-qa-card input")!;
        const tips = () => container.querySelector<HTMLButtonElement>(".ledger-qa-card button[aria-expanded]")!;
        await act(async () => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), "Costco last month");
          input().dispatchEvent(new Event("input", { bubbles: true }));
        });
        await act(async () => tips().click());
        expect(tips().getAttribute("aria-expanded")).toBe("true");
        const placeholder = input().placeholder;
        const same = () => {
          expect(input().value).toBe("Costco last month");
          expect(input().placeholder).toBe(placeholder);
          expect(tips().getAttribute("aria-expanded")).toBe("true");
        };
        await pickUp("runway");
        await hoverOver("safe_to_spend");
        expect(hero()).toBeNull();
        same();
        await hoverOver("stat_net_worth");
        expect(hero()).not.toBeNull();
        same();
        await letGo(true);
        same();
      });
    });
  });

  it("clears the spoken message when customizing ends", async () => {
    await render(props({ layoutWidgets: ORDER }));
    chooseLayoutOption("Customize");
    act(() => item("stat_cash").querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!.click());
    expect(status()!.textContent).not.toBe("");
    chooseLayoutOption("Done customizing");
    chooseLayoutOption("Customize");
    expect(status()!.textContent).toBe("");
  });

  it("has exactly one live region while customizing, and the library adds none", async () => {
    const live = () => document.body.querySelectorAll('[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])').length;
    await render(props({ layoutWidgets: ORDER }));
    const before = live();
    chooseLayoutOption("Customize");
    // The library sets its own live region up on the next animation frame, so wait for it before counting.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(live()).toBe(before + 1);
    expect(document.body.querySelectorAll("[data-layout-announcer]")).toHaveLength(1);
  });
});

// VS-151 Task 5: at phone width, Customize shows a title-only list of Up / Down / To top / Move before... in place of the
// cards. Not proven here: how it looks (spacing, 44px targets, wrapping) or a real window being resized; those need a screenshot.
describe("Customize at a narrow window: the reorder list (VS-151)", () => {
  const ORDER: WidgetId[] = ["stat_net_worth", "stat_cash", "runway", "net_worth_trend"];
  const status = () => container.querySelector<HTMLElement>("[data-layout-announcer]");
  const listIds = () => [...container.querySelectorAll<HTMLElement>("[data-reorder-id]")].map((el) => el.dataset.reorderId);
  const cardIds = () => [...container.querySelectorAll<HTMLElement>("[data-widget-id]")].map((el) => el.dataset.widgetId);
  const named = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.getAttribute("aria-label") === name)!;
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  let win: ReturnType<typeof stubWindowWidth>;
  const resize = (px: number) => act(() => win.setWidth(px));
  beforeEach(() => {
    stubCardRects([...ORDER, "safe_to_spend"]);
    win = stubWindowWidth(1000);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the cards, grips and arrows at a wide window, in Customize and out of it", async () => {
    await render(props({ layoutWidgets: ORDER }));
    expect(listIds()).toEqual([]);
    chooseLayoutOption("Customize");
    expect(listIds()).toEqual([]);
    expect(cardIds()).toEqual(ORDER);
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(ORDER.length);
    expect(container.querySelectorAll('button[aria-label="Move down"]')).toHaveLength(ORDER.length);
  });

  it("shows no list at a narrow window until Customize is on", async () => {
    win = stubWindowWidth(500);
    await render(props({ layoutWidgets: ORDER }));
    expect(listIds()).toEqual([]);
    expect(cardIds()).toEqual(ORDER);
    chooseLayoutOption("Customize");
    expect(listIds()).toEqual(ORDER);
    chooseLayoutOption("Done customizing");
    expect(listIds()).toEqual([]);
    expect(cardIds()).toEqual(ORDER);
  });

  it("replaces the cards with title-only rows, no figures even with Hide amounts off", async () => {
    win = stubWindowWidth(500);
    await render(props({ layoutWidgets: ORDER }));
    chooseLayoutOption("Customize");
    expect(cardIds()).toEqual([]);
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(0);
    const list = container.querySelector<HTMLElement>(".dashboard-reorder-list")!;
    expect(list.textContent).not.toMatch(/[$0-9]/);
    expect([...list.querySelectorAll(".dashboard-reorder-title")].map((t) => t.textContent)).toEqual(["Net Worth", "Cash", "Runway", "Net worth trend"]);
  });

  it("an action saves once and speaks through the one live region with the arrows' wording", async () => {
    const live = () => document.body.querySelectorAll('[role="status"], [role="alert"], [aria-live]:not([aria-live="off"])').length;
    win = stubWindowWidth(500);
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    const liveBefore = live();
    chooseLayoutOption("Customize");
    await settle();
    act(() => named("Move Net Worth down").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_cash", "stat_net_worth", "runway", "net_worth_trend"]);
    expect(status()!.textContent).toBe("Moved Net Worth to position 2 of 4.");
    expect(document.body.querySelectorAll("[data-layout-announcer]")).toHaveLength(1);
    expect(live()).toBe(liveBefore + 1);
    act(() => named("Move Runway to top").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(2);
    expect(status()!.textContent).toBe("Moved Runway to position 1 of 4.");
  });

  it("offers Detail on the rows of cards that have it, and saves the choice (UAT P04)", async () => {
    win = stubWindowWidth(500);
    const p = props({ layoutWidgets: ["income_flow", "stat_cash"] });
    await render(p);
    chooseLayoutOption("Customize");
    const row = (id: string) => container.querySelector<HTMLElement>(`[data-reorder-id="${id}"]`)!;
    expect(row("stat_cash").querySelector("[data-card-detail]")).toBeNull();
    act(() => row("income_flow").querySelector<HTMLButtonElement>("[data-card-detail] button")!.click());
    act(() => [...container.querySelectorAll<HTMLButtonElement>("[role='menuitemradio'], [role='option']")].find((o) => o.textContent?.includes("Full detail"))!.click());
    expect(p.onSetLayout).toHaveBeenCalledWith(["income_flow", "stat_cash"], expect.anything(), { income_flow: "full" });
  });

  it("Remove on a row saves the layout without that card and says so (DASH-1)", async () => {
    win = stubWindowWidth(500);
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    await settle();
    act(() => named("Remove Runway").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "stat_cash", "net_worth_trend"]);
    expect(status()!.textContent).toBe("Removed Runway.");
  });

  it("with Safe to spend off, it is not listed and the spoken position leaves it out", async () => {
    win = stubWindowWidth(500);
    const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway", "net_worth_trend"];
    const p = props({ layoutWidgets: layout, safeToSpendEnabled: false });
    await render(p);
    chooseLayoutOption("Customize");
    expect(listIds()).toEqual(["stat_net_worth", "runway", "net_worth_trend"]);
    act(() => named("Move Net worth trend to top").click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["net_worth_trend", "stat_net_worth", "safe_to_spend", "runway"]);
    expect(status()!.textContent).toBe("Moved Net worth trend to position 1 of 3.");
  });

  // D-020: Move before... onto the card right after the moved one (or the next visible one past a hidden card) is a no-op.
  it("Move before... that changes nothing saves nothing and speaks nothing (D-020)", async () => {
    win = stubWindowWidth(500);
    const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway", "net_worth_trend"];
    const p = props({ layoutWidgets: layout, safeToSpendEnabled: false });
    await render(p);
    chooseLayoutOption("Customize");
    const pickFirstOption = async (id: WidgetId) => {
      await act(async () => container.querySelector<HTMLButtonElement>(`[data-reorder-id="${id}"] .menu-select-toggle`)!.click());
      await act(async () => document.querySelector<HTMLButtonElement>("[role='menuitemradio']")!.click());
    };
    // Net Worth's first option is Runway, which is already next visible card (hidden Safe to spend sits between).
    await pickFirstOption("stat_net_worth");
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    expect(status()!.textContent).toBe("");
    expect(listIds()).toEqual(["stat_net_worth", "runway", "net_worth_trend"]);
  });

  // Review Focus 5: resizing across the breakpoint mid-Customize, or mid-drag, loses and duplicates nothing.
  it("crossing the breakpoint and back with an unsaved Customize loses and duplicates nothing", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    expect(cardIds()).toEqual(ORDER);
    await resize(500);
    expect(listIds()).toEqual(ORDER);
    await resize(1000);
    expect(listIds()).toEqual([]);
    expect(cardIds()).toEqual(ORDER);
    expect(new Set(cardIds()).size).toBe(ORDER.length);
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(ORDER.length);
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
  });

  it("crossing the breakpoint with a card held ends the drag, saves nothing and keeps every card in order", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    await settle();
    await act(async () => { dragManager.current!.actions.start({ source: "stat_net_worth", coordinates: { x: 4, y: 4 } }); });
    await settle();
    await act(async () => { void dragManager.current!.actions.setDropTarget("net_worth_trend"); });
    await settle();
    expect(cardIds()).not.toEqual(ORDER);
    await resize(500);
    await settle();
    expect(listIds()).toEqual(ORDER);
    await resize(1000);
    await settle();
    expect(cardIds()).toEqual(ORDER);
    expect(new Set(cardIds()).size).toBe(ORDER.length);
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    expect(status()!.textContent).toBe("");
  });
});

describe("Dashboard colours", () => {
  const point = (debt: string, i: number) => ({
    month_label: `M${i}`,
    value: "0",
    cash: "4000.00",
    debt,
    investments: "0",
    as_of: `2026-0${i + 1}-28`,
  });
  const loan = account({ id: 2, name: "Car loan", account_type: "loan", starting_balance: "8000.00", current_balance: "8000.00" });
  const debtTile = () => container.querySelector<HTMLElement>('[data-stat="debt"]')!;

  it("keeps a growing debt's amount and tile neutral, and colours only its change line", async () => {
    await render(props({ accounts: [account({}), loan], netWorthHistory: [point("-5000.00", 0), point("-8000.00", 1)] }));
    const tile = debtTile();
    expect(tile.classList.contains("tint-neutral")).toBe(true);
    expect(tile.classList.contains("tint-red")).toBe(false);
    expect(tile.querySelector(".stat-value")!.className).toBe("stat-value");
    expect(tile.querySelector(".stat-delta")!.className).toBe("stat-delta down");
    expect(tile.querySelector(".stat-delta")!.textContent).toContain("▲");
    // Growing debt is the one case that keeps the warning icon.
    expect(tile.querySelector<HTMLElement>(".mini-ico")!.dataset.debtIcon).toBe("warning");
  });

  it("keeps a shrinking debt's amount neutral too, with a green change line and the plain icon", async () => {
    await render(props({ accounts: [account({}), loan], netWorthHistory: [point("-9000.00", 0), point("-8000.00", 1)] }));
    const tile = debtTile();
    expect(tile.querySelector(".stat-value")!.className).toBe("stat-value");
    expect(tile.querySelector(".stat-delta")!.className).toBe("stat-delta up");
    expect(tile.querySelector<HTMLElement>(".mini-ico")!.dataset.debtIcon).toBe("debt");
  });

  it("doesn't show the warning icon for debt with no history to compare", async () => {
    await render(props({ accounts: [account({}), loan] }));
    expect(debtTile().querySelector<HTMLElement>(".mini-ico")!.dataset.debtIcon).toBe("debt");
  });

  it("keeps a pinned debt account's tile and badge neutral", async () => {
    await render(props({ accounts: [account({}), loan], layoutWidgets: [...DEFAULT_LAYOUT, "account:2" as WidgetId] }));
    const widget = container.querySelector<HTMLElement>('[data-widget-id="account:2"] .stat')!;
    expect(widget.classList.contains("tint-neutral")).toBe(true);
    expect(widget.querySelector(".mini-ico")!.className).toBe("mini-ico neutral");
  });

  it("names the categories in the budget banner and still opens the details", async () => {
    await render(
      props({
        budgetAlerts: [
          { category: "Dining", budget_group: "flexible", budgeted: "100.00", actual: "150.00", pct: "150", level: "over", cap_enabled: false },
          { category: "Groceries", budget_group: "flexible", budgeted: "400.00", actual: "350.00", pct: "88", level: "warning", cap_enabled: false },
        ],
      }),
    );
    const banner = container.querySelector<HTMLButtonElement>(".budget-alert-banner")!;
    expect(banner.textContent).toBe("Dining is over its budget; Groceries is close to its budget");
    act(() => banner.click());
    expect(container.querySelector(".stat-detail-panel")?.textContent).toContain("Dining");
  });

  it("keeps the banner quiet when every alert is a budget used exactly in full", async () => {
    await render(
      props({
        budgetAlerts: [
          { category: "Mortgage", budget_group: "fixed", budgeted: "2140.00", actual: "2140.00", pct: "100", level: "warning", cap_enabled: false },
        ],
      }),
    );
    const banner = container.querySelector<HTMLButtonElement>(".budget-alert-banner")!;
    expect(banner.textContent).toBe("Mortgage has used its whole budget");
    expect(banner.className).toBe("budget-alert-banner budget-alert-banner-done");
    expect(banner.querySelector(".budget-alert-icon")).toBeNull();
  });

  it("keeps the warning look when any alert is over or close", async () => {
    await render(
      props({
        budgetAlerts: [
          { category: "Mortgage", budget_group: "fixed", budgeted: "2140.00", actual: "2140.00", pct: "100", level: "warning", cap_enabled: false },
          { category: "Groceries", budget_group: "flexible", budgeted: "800.00", actual: "700.00", pct: "88", level: "warning", cap_enabled: false },
        ],
      }),
    );
    const banner = container.querySelector<HTMLButtonElement>(".budget-alert-banner")!;
    expect(banner.className).toBe("budget-alert-banner");
    expect(banner.querySelector(".budget-alert-icon")).not.toBeNull();
  });
});

// QA-FUNC-003 / QA-GAP-001 (owner-approved 27 Oct 2026): two short Dashboard messages.
describe("Runway with under two weeks of history", () => {
  it("keeps the card and says why there is no figure yet", async () => {
    await render(props({ avgMonthlySpend: "0", enoughHistory: false }));
    const card = container.querySelector(".runway-card[data-runway-waiting]")!;
    expect(card).not.toBeNull();
    expect(card.textContent).toContain("Not enough history yet. Cash runway shows once you have 2 weeks of transactions.");
    expect(card.querySelector("svg")).toBeNull();
    expect(card.querySelector(".runway-headline")).toBeNull();
  });

  it("shows the figure as before once there is enough history", async () => {
    await render(props({ enoughHistory: true }));
    expect(container.querySelector(".runway-card[data-runway-waiting]")).toBeNull();
    expect(container.querySelector(".runway-headline")?.textContent).toContain("months of expenses covered");
  });

  it("says why there is no figure when there is history but no spending at all (VS-114: empty cards show a message)", async () => {
    await render(props({ avgMonthlySpend: "0", enoughHistory: true }));
    const card = container.querySelector(".runway-card")!;
    expect(card.textContent).toBe("No spending in the last 90 days, so there is no cash runway to show yet.");
    expect(card.querySelector("svg")).toBeNull();
  });

  it("defaults to enough history, so callers that do not know are unchanged", async () => {
    await render(props());
    expect(container.querySelector(".runway-card[data-runway-waiting]")).toBeNull();
  });
});

describe("Hidden accounts note under the money tiles", () => {
  const hiddenAccount = (id: number, name: string) => account({ id, name, hidden: true });
  const note = () => container.querySelector(".hidden-accounts-note");

  it("says how many hidden accounts the totals include", async () => {
    await render(props({ accounts: [account({}), hiddenAccount(2, "Old Savings")] }));
    expect(note()?.textContent).toBe("Includes 1 hidden account.");
    await render(props({ accounts: [account({}), hiddenAccount(2, "Old Savings"), hiddenAccount(3, "Old Card")] }));
    expect(note()?.textContent).toBe("Includes 2 hidden accounts.");
  });

  it("says nothing when no account is hidden", async () => {
    await render(props({ accounts: [account({})] }));
    expect(note()).toBeNull();
  });

  it("sits with the stat tiles and the totals still count the hidden account", async () => {
    await render(props({ accounts: [account({ current_balance: "100.00" }), account({ id: 2, name: "Old Savings", current_balance: "12.00", hidden: true })] }));
    expect(container.querySelector('[data-widget-id="stat_investments"]')!.nextElementSibling).toBe(note());
    expect(container.querySelector('[data-widget-id="stat_cash"]')!.textContent).toContain("$112.00");
  });
});

describe('Pinned Net worth by person table', () => {
  it('lets a long unbroken member name wrap inside the card', async () => {
    const name = 'QA' + 'Unbroken'.repeat(10);
    await render(props({ layoutWidgets: ['net_worth_by_member'], familyMembers: [{ id: 1, name }], accounts: [account({ id: 1, member_id: 1, member_name: name })] }));
    const cell = [...container.querySelectorAll<HTMLElement>('td')].find((td) => td.textContent === name)!;
    expect(cell).toBeTruthy();
    // The wrapping rule lives in SharedCards.css (.member-name-cell), shared with the Reports member table; breakdownListStyles.test.ts reads the rule.
    expect(cell.className).toBe('member-name-cell');
  });
});


describe("v9 recent transactions", () => {
  it("shows a compact accessible list with account, category fallback and See all navigation", async () => {
    const onOpenTransactions = vi.fn();
    await render(props({ layoutWidgets: ["recent_transactions"], onOpenTransactions,
      transactions: [{ id: 91, date: "2026-11-14", description: "Local market", amount: "-12.00", category: null,
        account_id: 1, account_name: "Everyday checking", tags: [], split_count: 0, transfer_counterpart_id: null, category_source: "user", confidence: null, applied_to_debt: null, principal_amount: null, member_id: null, member_name: null, notes: null, excluded_from_budget: false }],
    }));
    const widget = container.querySelector('[data-widget-id="recent_transactions"]')!;
    expect(widget.querySelector("table")).toBeNull();
    const row = widget.querySelector<HTMLButtonElement>(".recent-transaction")!;
    expect(row?.textContent).toContain("Local market");
    expect(row?.textContent).toContain("Everyday checking");
    expect(row?.querySelector(".recent-transaction-detail")?.textContent).toContain(" \u00b7 Everyday checking");
    expect(row?.textContent).toContain("Needs a category");
    expect(row?.textContent).toContain("$12.00");
    expect(row?.querySelector("svg")).not.toBeNull();
    act(() => row.click());
    const seeAll = [...widget.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === "See all")!;
    act(() => seeAll.click());
    expect(onOpenTransactions).toHaveBeenCalledTimes(2);
  });
  it("preserves the empty state and link when no transactions exist", async () => {
    await render(props({ layoutWidgets: ["recent_transactions"] }));
    const widget = container.querySelector('[data-widget-id="recent_transactions"]')!;
    expect(widget.textContent).toContain("No transactions yet");
    expect(widget.textContent).toContain("See all");
  });
});

describe("Recent transactions detail (VS-121)", () => {
  // Ids run upwards and dates repeat in pairs, so the newest-date then highest-id order is exercised.
  const ledger = (count: number) => Array.from({ length: count }, (_, i) => ({
    id: i + 1, date: `2026-11-${String(Math.floor(i / 2) + 1).padStart(2, "0")}`, description: `Payee ${i + 1}`, amount: "-1.00", category: null,
    account_id: 1, account_name: "Everyday checking", tags: [], split_count: 0, transfer_counterpart_id: null, category_source: "user" as const, confidence: null, applied_to_debt: null, principal_amount: null, member_id: null, member_name: null, notes: null, excluded_from_budget: false,
  }));
  const card = () => container.querySelector('[data-widget-id="recent_transactions"]')!;
  const names = () => [...card().querySelectorAll(".recent-transaction-info > span:first-child")].map((n) => n.textContent);
  const show = (count: number, full: boolean, onOpenReport = vi.fn()) => render(props({
    layoutWidgets: ["recent_transactions"], transactions: ledger(count), onOpenReport,
    cardDetails: full ? { recent_transactions: "full" } : {},
  }));

  it("shows 8 rows in Summary and 20 in Full detail, newest first in the same order", async () => {
    await show(25, false);
    const summary = names();
    expect(summary).toEqual([25, 24, 23, 22, 21, 20, 19, 18].map((n) => `Payee ${n}`));
    await show(25, true);
    expect(names()).toHaveLength(20);
    expect(names().slice(0, 8)).toEqual(summary);
    expect(names()[19]).toBe("Payee 6");
  });

  it("shows every transaction in Full detail when there are fewer than 20", async () => {
    await show(12, true);
    expect(names()).toHaveLength(12);
  });

  it.each([["Summary", false], ["Full detail", true]])("opens the Transactions report from %s and keeps See all", async (_, full) => {
    const onOpenReport = vi.fn();
    await show(3, full as boolean, onOpenReport);
    act(() => card().querySelector<HTMLElement>(".open-full-report")!.click());
    expect(onOpenReport).toHaveBeenCalledWith({ page: "transactions" });
    expect([...card().querySelectorAll("button")].some((b) => b.textContent === "See all")).toBe(true);
  });
});

describe("Links into pages with tabs (VS-31 step 3)", () => {
  const link = (label: string) =>
    [...container.querySelectorAll<HTMLElement>(".clickable-row")].find(el => el.textContent?.includes(label))!;
  const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); };

  it('"Open full report →" on Top merchants opens Cash Flow on Look at one month', async () => {
    const onOpenReport = vi.fn();
    await render(props({ layoutWidgets: ["top_merchants"], onOpenReport }));
    expect(container.textContent).not.toContain("View Cash Flow");
    await click(link("Open full report"));
    expect(onOpenReport).toHaveBeenCalledWith({ page: "cashflow", tab: "one-month" });
  });

  it('"Open full report →" on Debt payoff opens Cash Flow on Debt payoff', async () => {
    const onOpenReport = vi.fn();
    await render(props({ layoutWidgets: ["debt_payoff"], onOpenReport }));
    expect(container.textContent).not.toContain("Open payoff planner");
    await click(link("Open full report"));
    expect(onOpenReport).toHaveBeenCalledWith({ page: "cashflow", tab: "debt" });
  });

  it('"Open full report →" on Net worth by person opens Reports on Tags and people', async () => {
    const p = props({ layoutWidgets: ["net_worth_by_member"], onOpenReport: vi.fn() });
    await render(p);
    await click(link("Open full report"));
    expect(p.onOpenReport).toHaveBeenCalledWith({ page: "reports", tab: "people" });
  });

  it('"Open full report →" on Allocation opens Investments on Mix and targets', async () => {
    const p = props({ layoutWidgets: ["allocation"], onOpenReport: vi.fn() });
    await render(p);
    await click(link("Open full report"));
    expect(p.onOpenReport).toHaveBeenCalledWith({ page: "investments", tab: "mix" });
    expect(document.body.textContent).not.toContain("View Investments");
  });

  it("keeps the pinned Allocation donut as it was, with no Show values button (VS-160)", async () => {
    const holding = { id: 1, account_id: 9, account_name: "Brokerage", symbol: "VTI", name: "Total market", shares: "1", price: "100.00", cost_basis: "90.00", asset_class: "US Stocks", value: "100.00", gain_loss: "10.00", prev_close: null, day_gain_loss: null };
    await render(props({ layoutWidgets: ["allocation"], investmentCards: investmentData([holding]) }));
    expect(document.querySelector(".donut-with-legend circle")).not.toBeNull();
    expect(document.body.textContent).not.toContain("Show values");
    expect(document.querySelector(".donut-values")).toBeNull();
  });

  it("the pinned investment account widget opens that account on Holdings, by click or keyboard (VS-120)", async () => {
    const holding = { id: 1, account_id: 9, account_name: 'Joe\'s "Roth" [IRA]', symbol: "VTI", name: "Total market", shares: "1", price: "100.00", cost_basis: "90.00", asset_class: "US Stocks", value: "100.00", gain_loss: "10.00", prev_close: null, day_gain_loss: null };
    const p = props({ layoutWidgets: [`investment:${holding.account_name}` as WidgetId], holdings: [holding], onOpenReport: vi.fn() });
    await render(p);
    const target = { page: "investments", tab: "holdings", account: holding.account_name };
    await click(link("View in Investments"));
    expect(p.onOpenReport).toHaveBeenLastCalledWith(target);
    const row = link("View in Investments").closest<HTMLElement>('[role="link"]')!;
    expect(row.tabIndex).toBe(0);
    expect(row.title).toBe("Open this account on Investments");
    for (const key of ["Enter", " "]) await act(async () => { row.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });
    expect(p.onOpenReport).toHaveBeenCalledTimes(3);
    expect(p.onOpenReport).toHaveBeenLastCalledWith(target);
  });
});

// VS-46: watch tiles. This month's spending so far on one category, tag, store or saved filter, against a usual month
// (the average of the last 3 full months), with a link to the matching transactions.
describe("watch tiles", () => {
  const now = new Date();
  // A date `back` months before this month, on day `day` (day 1 is always on or before today).
  const ymd = (back: number, day: number) => {
    const d = new Date(now.getFullYear(), now.getMonth() - back, day);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const tx = (id: number, date: string, amount: string, over: Partial<Transaction> = {}): Transaction => ({
    id, transfer_counterpart_id: null, date, description: "Corner Cafe", amount, category: "Coffee", category_source: "user", confidence: null,
    account_id: 1, account_name: "Everyday checking", applied_to_debt: null, principal_amount: null, split_count: 0, tags: ["treat"],
    member_id: null, member_name: null, notes: null, excluded_from_budget: false, ...over,
  });
  const history = [tx(1, ymd(3, 1), "-30.00"), tx(2, ymd(2, 1), "-60.00"), tx(3, ymd(1, 1), "-90.00"), tx(4, ymd(0, 1), "-12.50")];
  const tile = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"] [data-watch-tile]`)!;

  it("shows this month so far against the usual month, and opens the matching transactions", async () => {
    const p = props({ transactions: history, layoutWidgets: ["watch:tag:treat" as WidgetId], onOpenWatch: vi.fn() });
    await render(p);
    const t = tile("watch:tag:treat");
    expect(t.querySelector(".stat-label")?.textContent).toBe("treat");
    expect(t.querySelector(".stat-value")?.textContent).toBe("$12.50");
    expect(t.textContent).toContain("Tag · spent this month so far");
    expect(t.querySelector("[data-watch-usual]")?.textContent).toBe("Usual month: $60.00");
    await act(async () => t.querySelector<HTMLElement>(".clickable-row")!.click());
    expect(p.onOpenWatch).toHaveBeenCalledWith({ kind: "tag", name: "treat" });
  });

  it("counts a category like Budget, from Budget's per-category spending, and says when split lines are involved", async () => {
    const p = props({
      transactions: [...history, tx(5, ymd(0, 1), "-40.00", { category: null, split_count: 2 })],
      categories: ["Coffee"],
      spendingThisMonth: [{ category: "Coffee", amount: "20.00" }],
      watchCategoryHistory: [[{ category: "Coffee", amount: "10.00" }], [{ category: "Coffee", amount: "20.00" }], [{ category: "Coffee", amount: "30.00" }]],
      layoutWidgets: ["watch:category:Coffee" as WidgetId],
    });
    await render(p);
    const t = tile("watch:category:Coffee");
    expect(t.querySelector(".stat-value")?.textContent).toBe("$20.00");
    expect(t.querySelector("[data-watch-usual]")?.textContent).toBe("Usual month: $20.00");
    expect(t.querySelector("[data-watch-split-note]")?.textContent).toBe("Split lines count by their own category, like Budget, so the list may not add up to this.");
  });

  it("leaves a month with no transactions at all out of the usual month, rather than counting it as $0", async () => {
    // Two months back has nothing recorded in any account (say, a missed import): only 30 and 90 are averaged.
    const gap = history.filter((t) => t.date !== ymd(2, 1));
    await render(props({ transactions: gap, layoutWidgets: ["watch:tag:treat" as WidgetId] }));
    expect(tile("watch:tag:treat").querySelector("[data-watch-usual]")?.textContent).toBe("Usual month: $60.00");
  });

  it("says there is no usual month yet without a full month of history", async () => {
    await render(props({ transactions: [tx(1, ymd(0, 1), "-5.00")], layoutWidgets: ["watch:store:corner" as WidgetId] }));
    expect(tile("watch:store:corner").querySelector("[data-watch-usual]")?.textContent).toBe("No usual month yet. It needs a full month of history.");
  });

  it("says when a watched category, tag or saved filter no longer exists, and removes the tile on request", async () => {
    const p = props({
      transactions: history,
      categories: ["Groceries"],
      tags: ["treat"],
      savedFilters: [],
      savedFiltersLoaded: true,
      layoutWidgets: ["watch:category:Coffee", "watch:tag:gone", "watch:filter:Trips", "stat_cash"] as WidgetId[],
    });
    await render(p);
    expect(tile("watch:category:Coffee").textContent).toContain("This category no longer exists. It may have been renamed or deleted.");
    expect(tile("watch:tag:gone").textContent).toContain("This tag no longer exists.");
    expect(tile("watch:filter:Trips").textContent).toContain("This saved filter no longer exists.");
    await act(async () => [...tile("watch:tag:gone").querySelectorAll("button")].find((b) => b.textContent === "Remove tile")!.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["watch:category:Coffee", "watch:filter:Trips", "stat_cash"]);
  });

  it("does not call a saved filter missing before the saved filters have loaded", async () => {
    await render(props({ transactions: history, savedFilters: [], savedFiltersLoaded: false, layoutWidgets: ["watch:filter:Trips" as WidgetId] }));
    expect(container.querySelector('[data-widget-id="watch:filter:Trips"]')?.textContent).not.toContain("no longer exists");
  });

  it("uses a saved filter's settings without its dates", async () => {
    const saved = { name: "Treats", searchText: "", filterCategory: "Coffee", filterAccountIds: "all" as const, filterMemberIds: "all" as const, filterFrom: "2000-01-01", filterTo: "2000-01-31", filterTag: "all" };
    await render(props({ transactions: history, savedFilters: [saved], savedFiltersLoaded: true, layoutWidgets: ["watch:filter:Treats" as WidgetId] }));
    expect(tile("watch:filter:Treats").querySelector(".stat-value")?.textContent).toBe("$12.50");
  });
});

// DASH-5: Safe to spend leaving the first slot re-creates its card; keyboard focus must stay on the arrow that was pressed.
describe("Moving Safe to spend out of the first slot (DASH-5)", () => {
  const forecast = { uses_recurring: false, start_balance: "1000.00", points: [], events: [], daily_baseline: "0", enough_history: true };
  const START: WidgetId[] = ["safe_to_spend", "stat_net_worth", "runway"];
  // Props are built once so the arrays handed to the view keep their identity; only the layout changes.
  function Live() {
    const [base] = useState(() => props({ safeToSpendEnabled: true, safeToSpendForecast: forecast }));
    const [layout, setLayout] = useState<WidgetId[]>(START);
    return <DashboardView {...base} layoutWidgets={layout} onSetLayoutWidgets={setLayout} />;
  }
  const arrow = (id: string, label: string) =>
    container.querySelector<HTMLButtonElement>(`[data-widget-id="${id}"] .dashboard-widget-controls button[aria-label="${label}"]`)!;

  it("keeps focus on the pressed Move down button after Safe to spend leaves the first slot", async () => {
    await act(async () => root.render(<Live />));
    chooseLayoutOption("Customize");
    const down = arrow("safe_to_spend", "Move down");
    down.focus();
    act(() => down.click());
    expect(document.activeElement).toBe(arrow("safe_to_spend", "Move down"));
  });
});

// Four cards across a phone leave each too narrow for a full figure, so it wrapped awkwardly.
it("shortens the card figure on a phone and keeps the full one in the opened panel", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
  const history = [{ month_label: "Oct 2026", as_of: "2026-10-27", value: "304678.17", cash: "45213.88", debt: "0.00", investments: "0.00" }];
  await render(props({ netWorthHistory: history, layoutWidgets: ["stat_net_worth"] }));
  const card = container.querySelector<HTMLButtonElement>('[data-widget-id="stat_net_worth"] button.stat')!;
  expect(card.querySelector(".stat-value")?.textContent).toBe("$304.7k");
  act(() => card.click());
  expect(container.querySelector(".stat-detail-panel")?.textContent).toContain("$304,678.17");
});

// VS-114: each part of the old combined cards is a card of its own.
describe("split cards", () => {
  const item = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
  const headings = (el: Element) => [...el.querySelectorAll(".card .reports-section-title")].map((t) => t.textContent);

  it("draws only its own card for each new id", async () => {
    const expected: [WidgetId, RegExp][] = [
      ["net_worth_trend", /^Net worth trend$/],
      ["spending_this_month", /^Spending in .+ so far$/],
      ["month_budget", /^This month's budget$/],
      ["upcoming_bills", /^Upcoming bills$/],
      ["insights", /^Insights$/],
      ["needs_a_look", /^To do$/],
    ];
    for (const [id, heading] of expected) {
      await render(props({ layoutWidgets: [id], monthReviewOffer: null }));
      expect(item(id).querySelectorAll(".card")).toHaveLength(1);
      expect(headings(item(id))).toEqual([expect.stringMatching(heading)]);
    }
  });

  it("This month's budget has an Open full report link to the Budget page (VS-121)", async () => {
    const onOpenReport = vi.fn();
    await render(props({ layoutWidgets: ["month_budget"], onOpenReport }));
    const link = item("month_budget").querySelector<HTMLElement>(".open-full-report")!;
    expect(link.textContent).toBe("Open full report →");
    act(() => link.click());
    expect(onOpenReport).toHaveBeenCalledWith({ page: "budget" });
  });

  it("removing This month's budget leaves Upcoming bills where it was", async () => {
    const p = props({ layoutWidgets: ["month_budget", "upcoming_bills"] });
    await render(p);
    chooseLayoutOption("Customize");
    act(() => item("month_budget").querySelector<HTMLButtonElement>('button[aria-label="Remove widget"]')!.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["upcoming_bills"]);
    await render({ ...p, layoutWidgets: ["upcoming_bills"] });
    expect(item("upcoming_bills").textContent).toContain("Nothing due soon.");
  });

  it("every card says something on a profile with nothing in it", async () => {
    const ids = WIDGET_CATALOG.map((w) => w.id).filter((id) => id !== "safe_to_spend");
    for (const enoughHistory of [false, true]) {
      await render(props({ accounts: [], monthReviewOffer: null, avgMonthlySpend: "0", enoughHistory, layoutWidgets: ids, investmentCards: investmentData([]) }));
      for (const id of ids) expect([id, item(id)?.textContent?.trim() ?? ""]).not.toEqual([id, ""]);
      expect(item("needs_a_look").textContent).toContain("Nothing to do right now.");
      expect(item("insights").textContent).toContain("No insights yet.");
    }
    expect(item("runway").textContent).toContain("No spending in the last 90 days");
  });

  it("keeps insights off the To do card, and says nothing to do only without to-do items or budget alerts", async () => {
    const insights = [{ kind: "pace", severity: "warning" as const, message: "Dining is up this month." } as Props["insights"][number]];
    const budgetAlerts = [{ category: "Dining", budgeted: "100.00", actual: "150.00" } as Props["budgetAlerts"][number]];
    const p = props({ monthReviewOffer: null, accounts: [], layoutWidgets: ["needs_a_look", "insights"], insights, budgetAlerts });
    await render(p);
    expect(item("insights").textContent).toContain("Dining is up this month.");
    expect(item("needs_a_look").textContent).not.toContain("Dining is up this month.");
    expect(item("needs_a_look").textContent).not.toContain("Nothing to do right now.");
    act(() => item("needs_a_look").querySelector<HTMLButtonElement>(".budget-alert-banner")!.click());
    expect(item("needs_a_look").textContent).toContain("this month's budget alerts");

    await render({ ...p, budgetAlerts: [], monthReviewOffer: { year: 2026, month: 8, label: "August 2026" } });
    expect(item("needs_a_look").querySelector(".todo-list")).not.toBeNull();
    expect(item("needs_a_look").textContent).not.toContain("Nothing to do right now.");
  });

  it("hides the amounts on every split card with Hide amounts on", async () => {
    const layout: WidgetId[] = ["net_worth_trend", "spending_this_month", "month_budget", "upcoming_bills", "insights"];
    await render(props({
      layoutWidgets: layout,
      netWorthHistory: [
        { month_label: "Sep 2026", as_of: "2026-09-30", value: "1000.00", cash: "1000.00", debt: "0.00", investments: "0.00" },
        { month_label: "Oct 2026", as_of: "2026-10-27", value: "2500.00", cash: "2500.00", debt: "0.00", investments: "0.00" },
      ],
      spendingThisMonth: [{ category: "Dining", amount: "321.00" }],
      report: { total_saved: "0", income_total: "0", month_label: "October 2026", budget_actuals: [{ category: "Dining", budget_group: "flexible", budgeted: "400.00", actual: "321.00", cap_enabled: false, rollover: "0", rollover_enabled: false }] },
      recurring: [{ id: 1, merchant: "Power Co", amount: "-90.00", category: null, next_date: "2026-11-01" } as never],
      insights: [{ severity: "info", message: "Dining is $321.00 so far." } as Props["insights"][number]],
    }));
    const stop = startPrivacyMask(container);
    try {
      for (const id of layout) {
        expect([id, /\$\s?\d/.test(item(id).textContent ?? "")]).toEqual([id, false]);
        expect([id, item(id).textContent?.includes("••••")]).toEqual([id, true]);
      }
    } finally {
      stop();
    }
  });
});

describe("naming pinned cards (VS-114)", () => {
  const item = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
  const status = () => container.querySelector<HTMLElement>("[data-layout-announcer]")!;

  it("announces a moved pinned card by the account, goal, investment account or watched name", async () => {
    const pinned: [WidgetId, string][] = [
      ["account:1", "Everyday checking"],
      ["bucket:4", "Holiday"],
      ["investment:Brokerage", "Brokerage"],
      ["watch:tag:treat", "treat"],
    ];
    const p = props({
      layoutWidgets: [...pinned.map(([id]) => id), "runway"],
      buckets: [{ id: 4, name: "Holiday", saved_amount: "10.00", target_amount: null, target_date: null, color: null, icon_key: null } as never],
      holdings: [{ account_name: "Brokerage", value: "10.00", gain_loss: "0.00", asset_class: null } as never],
    });
    await render(p);
    chooseLayoutOption("Customize");
    for (const [index, [id, name]] of pinned.entries()) {
      act(() => item(id).querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!.click());
      expect(status().textContent).toBe(`Moved ${name} to position ${index + 2} of 5.`);
    }
  });
});

describe("saved layouts and card widths (VS-116)", () => {
  const stored = (presets: unknown) =>
    invokeMock.mockImplementation((async (cmd: string, args?: { key?: string }) => {
      if (cmd === "get_current_generation") return 1;
      return args?.key === "dashboard_custom_layouts" && cmd === "get_profile_ui_state" ? JSON.stringify(presets) : null;
    }) as never);
  afterEach(() => stored([]));

  it("applying a saved layout brings back its widths", async () => {
    stored([{ name: "Wide", version: 2, widgets: ["runway", "insights"], widths: { runway: 12 } }]);
    const p = props();
    await render(p);
    chooseLayoutOption("Wide");
    expect(p.onSetLayout).toHaveBeenCalledWith(["runway", "insights"], { runway: 12 });
  });

  it("names the saved layout only while the widths match too", async () => {
    stored([{ name: "Wide", version: 2, widgets: ["runway"], widths: { runway: 12 } }]);
    await render(props({ layoutWidgets: ["runway"], cardWidths: { runway: 12 } }));
    expect(layoutTrigger().textContent).toContain("Wide");
    await render(props({ layoutWidgets: ["runway"], cardWidths: {} }));
    expect(layoutTrigger().textContent).toContain("Custom (unsaved)");
  });

  it("applying a saved layout brings back its details, and one without details passes none", async () => {
    stored([
      { name: "Deep", version: 2, widgets: ["daily_spending"], details: { daily_spending: "full" } },
      { name: "Plain", version: 2, widgets: ["runway"] },
    ]);
    const p = props();
    await render(p);
    chooseLayoutOption("Deep");
    expect(p.onSetLayout).toHaveBeenLastCalledWith(["daily_spending"], {}, { daily_spending: "full" });
    chooseLayoutOption("Plain");
    expect(p.onSetLayout).toHaveBeenLastCalledWith(["runway"], {});
  });

  it("names the saved layout only while the details match too", async () => {
    stored([{ name: "Deep", version: 2, widgets: ["daily_spending"], details: { daily_spending: "full" } }]);
    await render(props({ layoutWidgets: ["daily_spending"], cardDetails: { daily_spending: "full" } }));
    expect(layoutTrigger().textContent).toContain("Deep");
    await render(props({ layoutWidgets: ["daily_spending"], cardDetails: {} }));
    expect(layoutTrigger().textContent).toContain("Custom (unsaved)");
  });

  it("saves the current details with a new layout", async () => {
    stored([]);
    await render(props({ layoutWidgets: ["daily_spending"], cardDetails: { daily_spending: "full" } }));
    act(() => [...container.querySelectorAll("button")].find((b) => b.textContent === "+ Save as")!.click());
    const input = container.querySelector<HTMLInputElement>(".saved-filter-form input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Mine");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLFormElement>(".saved-filter-form")!.requestSubmit());
    expect(invokeMock).toHaveBeenCalledWith("set_profile_ui_state", {
      key: "dashboard_custom_layouts",
      value: JSON.stringify([{ name: "Mine", widgets: ["daily_spending"], widths: {}, details: { daily_spending: "full" }, version: 2 }]),
      expectedGeneration: 1,
    });
  });

  it("saves the current widths with a new layout", async () => {
    stored([]);
    await render(props({ layoutWidgets: ["runway"], cardWidths: { runway: 6 } }));
    act(() => [...container.querySelectorAll("button")].find((b) => b.textContent === "+ Save as")!.click());
    const input = container.querySelector<HTMLInputElement>(".saved-filter-form input")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Mine");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector<HTMLFormElement>(".saved-filter-form")!.requestSubmit());
    expect(invokeMock).toHaveBeenCalledWith("set_profile_ui_state", {
      key: "dashboard_custom_layouts",
      value: JSON.stringify([{ name: "Mine", widgets: ["runway"], widths: { runway: 6 }, version: 2 }]),
      expectedGeneration: 1,
    });
  });

  describe("warnings before replacing or deleting a saved layout", () => {
    const button = (text: string) => [...container.querySelectorAll("button")].find((b) => b.textContent === text);
    /** Every value written to the saved-layouts key so far (loading may already write once or twice). */
    const savedWrites = () =>
      (invokeMock.mock.calls as unknown as [string, { key?: string; value?: string } | undefined][])
        .filter(([cmd, args]) => cmd === "set_profile_ui_state" && args?.key === "dashboard_custom_layouts")
        .map(([, args]) => args!.value!);
    const wide = { name: "Wide", version: 2, widgets: ["runway"], widths: { runway: 12 } };
    const typeName = (name: string) => {
      const input = container.querySelector<HTMLInputElement>(".saved-filter-form input")!;
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    async function openSaveAs() {
      stored([wide]);
      await render(props({ layoutWidgets: ["runway", "insights"], cardWidths: {} }));
      act(() => button("+ Save as")!.click());
    }

    it("says a name is already in use, and the button then says Replace", async () => {
      await openSaveAs();
      typeName("Mine");
      expect(container.querySelector("[data-layout-name-taken]")).toBeNull();
      expect(button("Save")).toBeDefined();
      typeName("Wide");
      expect(container.querySelector("[data-layout-name-taken]")!.textContent).toBe('A saved layout is already called "Wide". Saving will replace it.');
      expect(button("Replace")).toBeDefined();
      expect(button("Save")).toBeUndefined();
    });

    it("still replaces the old layout when the person chooses Replace", async () => {
      await openSaveAs();
      typeName("Wide");
      await act(async () => container.querySelector<HTMLFormElement>(".saved-filter-form")!.requestSubmit());
      expect(JSON.parse(savedWrites().at(-1)!)).toEqual([{ name: "Wide", widgets: ["runway", "insights"], widths: {}, version: 2 }]);
    });

    it("asks before deleting, and keeps the layout on Cancel", async () => {
      stored([wide]);
      await render(props({ layoutWidgets: ["runway"], cardWidths: { runway: 12 } }));
      const writesBefore = savedWrites().length;
      act(() => button("Delete")!.click());
      expect(container.querySelector("[data-delete-layout-confirm]")!.textContent).toContain('Delete "Wide"?');
      expect(savedWrites()).toHaveLength(writesBefore);
      act(() => button("Cancel")!.click());
      expect(container.querySelector("[data-delete-layout-confirm]")).toBeNull();
      expect(button("Delete")).toBeDefined();
      expect(savedWrites()).toHaveLength(writesBefore);
    });

    it("deletes the layout only after the second click", async () => {
      stored([wide]);
      await render(props({ layoutWidgets: ["runway"], cardWidths: { runway: 12 } }));
      const writesBefore = savedWrites().length;
      act(() => button("Delete")!.click());
      expect(savedWrites()).toHaveLength(writesBefore);
      await act(async () => button("Delete")!.click());
      expect(savedWrites()).toHaveLength(writesBefore + 1);
      expect(savedWrites().at(-1)).toBe("[]");
    });
  });
});

describe("12-column grid and card sizes (VS-115)", () => {
  const grid = () => container.querySelector<HTMLElement>(".dashboard-grid")!;
  const card = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
  const sizeToggle = (id: string) => card(id).querySelector<HTMLButtonElement>(".dashboard-widget-size .menu-select-toggle");
  /** The grid's own children in order: a card by its id, the note and the detail panel by name. */
  const gridItems = () => [...grid().children].map((el) => (el as HTMLElement).dataset.widgetId ?? (el.matches(".stat-detail-panel") ? "panel" : el.matches(".hidden-accounts-note") ? "note" : "?"));
  async function customize(p: Props) {
    await render(p);
    chooseLayoutOption("Customize");
  }
  function sizeOptions(id: string): string[] {
    act(() => sizeToggle(id)!.click());
    const labels = [...card(id).querySelectorAll("[role='menuitemradio']")].map((b) => b.textContent!.replace("✓", "").trim());
    act(() => sizeToggle(id)!.click());
    return labels;
  }

  it("draws every card as a child of one grid, carrying its width", async () => {
    await render(props({ layoutWidgets: ["stat_cash", "needs_a_look", "net_worth_trend", "account:1", "runway"], cardWidths: { needs_a_look: 8, stat_cash: 12 } }));
    expect(container.querySelectorAll(".dashboard-grid")).toHaveLength(1);
    expect([...grid().children].map((el) => [(el as HTMLElement).dataset.widgetId, (el as HTMLElement).dataset.cardWidth])).toEqual([
      // A width the card does not allow reads as its default.
      ["stat_cash", "3"], ["needs_a_look", "8"], ["net_worth_trend", "8"], ["account:1", "4"], ["runway", "4"],
    ]);
    expect(sizeToggle("runway")).toBeNull();
  });

  it("offers each card only the widths it allows, under the card's name", async () => {
    await customize(props({ layoutWidgets: ["stat_cash", "runway", "net_worth_trend", "debt_payoff", "account:1", "insights"] }));
    expect(sizeToggle("stat_cash")!.getAttribute("aria-label")).toBe("Size of Cash: Quarter width");
    expect(sizeToggle("account:1")!.getAttribute("aria-label")).toBe("Size of Everyday checking: One third width");
    expect(card("stat_cash").querySelector(".dashboard-widget-size")!.firstElementChild!.textContent).toBe("Size");
    const small = ["Quarter width", "One third width", "Half width"];
    expect(sizeOptions("stat_cash")).toEqual(small);
    expect(sizeOptions("account:1")).toEqual(small);
    expect(sizeOptions("runway")).toEqual(["One third width", "Half width", "Full width"]);
    expect(sizeOptions("net_worth_trend")).toEqual(["Half width", "Two thirds width", "Full width"]);
    expect(sizeOptions("debt_payoff")).toEqual(["Half width", "Two thirds width", "Full width"]);
    expect(sizeOptions("insights")).toEqual(["One third width", "Half width", "Two thirds width", "Full width"]);
  });

  it("saves a chosen size with the order unchanged, and drops it again at the default", async () => {
    const order: WidgetId[] = ["stat_cash", "insights", "runway"];
    const p = props({ layoutWidgets: order, cardWidths: { runway: 12 } });
    await customize(p);
    const choose = (id: string, label: string) => {
      act(() => sizeToggle(id)!.click());
      act(() => [...card(id).querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")].find((b) => b.textContent!.replace("✓", "").trim() === label)!.click());
    };
    choose("insights", "Full width");
    expect(p.onSetLayout).toHaveBeenLastCalledWith(order, { runway: 12, insights: 12 });
    choose("runway", "One third width");
    expect(p.onSetLayout).toHaveBeenLastCalledWith(order, {});
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
  });

  it("has no size menu on Safe to spend in the top row, where a width does nothing", async () => {
    const forecast = { uses_recurring: false, start_balance: "1000.00", points: [], events: [], daily_baseline: "0", enough_history: true };
    await customize(props({ layoutWidgets: ["safe_to_spend", "insights"], safeToSpendEnabled: true, safeToSpendForecast: forecast }));
    expect(sizeToggle("safe_to_spend")).toBeNull();
    expect(sizeToggle("insights")).not.toBeNull();
    await render(props({ layoutWidgets: ["insights", "safe_to_spend"], safeToSpendEnabled: true, safeToSpendForecast: forecast }));
    expect(sizeToggle("safe_to_spend")!.getAttribute("aria-label")).toBe("Size of Safe to spend: Full width");
  });

  it("has no size menu in the narrow-window reorder list", async () => {
    stubWindowWidth(500);
    try {
      await customize(props({ layoutWidgets: ["stat_cash", "insights"] }));
      expect(container.querySelector(".dashboard-reorder-list")).not.toBeNull();
      expect(container.querySelector(".dashboard-widget-size")).toBeNull();
      expect(container.querySelector(".dashboard-grid")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe("Summary or Full detail (VS-118)", () => {
    const detailToggle = (id: string) => card(id).querySelector<HTMLButtonElement>('[data-card-detail] .menu-select-toggle');
    const chooseDetail = (id: string, label: string) => {
      act(() => detailToggle(id)!.click());
      act(() => [...card(id).querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")].find((b) => b.textContent!.replace("✓", "").trim() === label)!.click());
    };

    it("offers a Detail menu only on cards that have a detail setting, beside Size", async () => {
      await customize(props({ layoutWidgets: ["stat_net_worth", "daily_spending"], cardDetails: {} }));
      expect(detailToggle("stat_net_worth")).toBeNull();
      expect(detailToggle("daily_spending")!.getAttribute("aria-label")).toBe("Detail of Daily spending: Summary");
      expect(sizeToggle("daily_spending")).not.toBeNull();
      act(() => detailToggle("daily_spending")!.click());
      expect([...card("daily_spending").querySelectorAll("[role='menuitemradio']")].map((b) => b.textContent!.replace("✓", "").trim())).toEqual(["Summary", "Full detail"]);
    });

    it("shows a card saved at full detail as Full detail", async () => {
      await customize(props({ layoutWidgets: ["daily_spending"], cardDetails: { daily_spending: "full" } }));
      expect(detailToggle("daily_spending")!.getAttribute("aria-label")).toBe("Detail of Daily spending: Full detail");
    });

    it("saves a chosen detail with the order and sizes unchanged, and drops it again at Summary", async () => {
      const order: WidgetId[] = ["stat_cash", "daily_spending"];
      const p = props({ layoutWidgets: order, cardWidths: { daily_spending: 12 }, cardDetails: {} });
      await customize(p);
      chooseDetail("daily_spending", "Full detail");
      expect(p.onSetLayout).toHaveBeenLastCalledWith(order, { daily_spending: 12 }, { daily_spending: "full" });
      await render({ ...p, cardDetails: { daily_spending: "full" } });
      chooseDetail("daily_spending", "Summary");
      expect(p.onSetLayout).toHaveBeenLastCalledWith(order, { daily_spending: 12 }, {});
      expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    });

    it("keeps the details when a size is chosen", async () => {
      const order: WidgetId[] = ["stat_cash", "daily_spending"];
      const p = props({ layoutWidgets: order, cardDetails: { daily_spending: "full" } });
      await customize(p);
      act(() => sizeToggle("stat_cash")!.click());
      act(() => [...card("stat_cash").querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")].find((b) => b.textContent!.replace("✓", "").trim() === "Half width")!.click());
      expect(p.onSetLayout).toHaveBeenLastCalledWith(order, { stat_cash: 6 }, { daily_spending: "full" });
    });
  });

  it("opens the detail panel after the last tile of the run that holds the clicked tile", async () => {
    await render(props({ layoutWidgets: ["stat_net_worth", "stat_cash", "runway", "stat_debt", "stat_investments"] }));
    act(() => card("stat_net_worth").querySelector("button")!.click());
    expect(gridItems()).toEqual(["stat_net_worth", "stat_cash", "panel", "runway", "stat_debt", "stat_investments"]);
  });

  it("keeps pinned tiles in the run, with the hidden-accounts note and then the panel after it", async () => {
    await render(props({
      accounts: [account({}), account({ id: 2, name: "Old Savings", hidden: true })],
      // Safe to spend is switched off, so it does not split the run.
      layoutWidgets: ["stat_cash", "safe_to_spend", "account:1", "insights"],
    }));
    act(() => card("stat_cash").querySelector("button")!.click());
    expect(gridItems()).toEqual(["stat_cash", "account:1", "note", "panel", "insights"]);
  });
});

describe("Upcoming bills card (VS-121)", () => {
  const card = () => container.querySelector<HTMLElement>('[data-widget-id="upcoming_bills"] .card')!;
  const item = (id: number, merchant: string, amount: string, next_date: string): Recurring => ({
    id, merchant, category: null, amount, cadence: "monthly", anchor_date: next_date, next_date,
    account_id: null, account_name: null, member_id: null, member_name: null, status: "keep",
  });
  const bill = item(1, "Landlord", "-1500.00", "2026-12-01");
  // Out of order, and one more than the card lists.
  const incomes = [6, 1, 5, 2, 4, 3].map((n) => item(10 + n, `Pay ${n}`, `${n}00.00`, `2026-12-0${n}`));
  const rows = () => [...card().querySelectorAll("[data-coming-in] .suggested-row .account-name-cell")].map((e) => e.textContent);
  const full = (recurring: Recurring[], over: Partial<Props> = {}) =>
    render(props({ layoutWidgets: ["upcoming_bills"], cardDetails: { upcoming_bills: "full" }, recurring, ...over }));

  it("keeps the Summary as it was, with the link at the foot", async () => {
    const onOpenReport = vi.fn();
    await render(props({ layoutWidgets: ["upcoming_bills"], recurring: [bill, ...incomes], onOpenReport }));
    expect(card().querySelectorAll(".suggested-row")).toHaveLength(1);
    expect(card().querySelector("[data-coming-in]")).toBeNull();
    expect(card().textContent).toBe(`Upcoming billsLandlord${formatDisplayDate(bill.next_date)}${formatAmount(bill.amount)}Open full report →`);
    act(() => card().querySelector<HTMLElement>(".open-full-report")!.click());
    expect(onOpenReport).toHaveBeenCalledWith({ page: "recurring" });
  });

  it("adds the next 5 income items under Coming in at Full detail", async () => {
    const onOpenRecurring = vi.fn();
    await full([bill, ...incomes], { onOpenRecurring });
    expect(card().querySelector("[data-coming-in]")!.textContent).toContain("Coming in");
    expect(rows()).toEqual(["Pay 1", "Pay 2", "Pay 3", "Pay 4", "Pay 5"]);
    expect(card().querySelector("[data-coming-in]")!.textContent).toContain(formatAmount("100.00"));
    expect(card().querySelectorAll(".reports-section-title")).toHaveLength(1);
    act(() => card().querySelector<HTMLElement>("[data-coming-in] .suggested-row")!.click());
    expect(onOpenRecurring).toHaveBeenCalledTimes(1);
  });

  it("leaves cancelled income out of Coming in, and keeps cancelled bills in the list", async () => {
    await full([{ ...bill, status: "canceled" }, { ...incomes[1], status: "canceled" }, incomes[4]]);
    expect(rows()).toEqual(["Pay 4"]);
    expect(card().textContent).toContain("Landlord");
  });

  it("leaves Coming in out when there is no income", async () => {
    await full([bill]);
    expect(card().querySelector("[data-coming-in]")).toBeNull();
    expect(card().textContent).not.toContain("Coming in");
  });

  it("still lists income when there are no bills", async () => {
    await full([incomes[0]]);
    expect(card().textContent).toContain("Nothing due soon.");
    expect(rows()).toEqual(["Pay 6"]);
  });

  it("hides the Coming in amounts with the rest", async () => {
    await full([bill, ...incomes]);
    const stop = startPrivacyMask(container);
    try {
      expect(card().textContent).not.toMatch(/\$\s?\d/);
    } finally {
      stop();
    }
  });
});

// VS-121 report inventory row 36: these cards were already there; this records how they follow their target.
describe("Pinned account and goal cards follow their target (VS-121)", () => {
  const item = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`);
  const goal = { id: 4, name: "Holiday", saved_amount: "10.00", target_amount: null, target_date: null, color: null, icon_key: null } as never;
  const layoutWidgets: WidgetId[] = ["account:1", "bucket:4", "runway"];

  it("shows the new name after a rename", async () => {
    await render(props({ layoutWidgets, buckets: [goal] }));
    expect(item("account:1")!.textContent).toContain("Everyday checking");
    expect(item("bucket:4")!.textContent).toContain("Holiday");
    await render(props({ layoutWidgets, accounts: [account({ name: "Bills account" })], buckets: [{ ...(goal as object), name: "Japan trip" } as never] }));
    expect(item("account:1")!.textContent).toContain("Bills account");
    expect(item("account:1")!.textContent).not.toContain("Everyday checking");
    expect(item("bucket:4")!.textContent).toContain("Japan trip");
    expect(item("bucket:4")!.textContent).not.toContain("Holiday");
  });

  // Goals have no hidden setting.
  it("still shows a hidden account", async () => {
    await render(props({ layoutWidgets, accounts: [account({ hidden: true })] }));
    expect(item("account:1")!.textContent).toContain("Everyday checking");
    expect(item("account:1")!.textContent).toContain("$4,000");
  });

  it("draws no card once the account or goal is deleted", async () => {
    await render(props({ layoutWidgets, accounts: [], buckets: [] }));
    for (const id of ["account:1", "bucket:4"]) expect([id, item(id)?.querySelector(".stat, .card") ?? null]).toEqual([id, null]);
    expect(item("runway")).not.toBeNull();
  });
});


it("says how much spending is left out for having no category, and offers to fix it", async () => {
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const onOpenUncategorized = vi.fn();
  const uncategorized = {
    id: 1, transfer_counterpart_id: null, date: today, description: "Shop", amount: "-112.00",
    category: null, category_source: null, confidence: null, account_id: 1, account_name: "Everyday checking",
    applied_to_debt: null, principal_amount: null, split_count: 0, tags: [], member_id: null, member_name: null,
    notes: null, excluded_from_budget: false,
  };
  await render(props({ transactions: [uncategorized], onOpenUncategorized, layoutWidgets: WIDGET_CATALOG.map((w) => w.id) }));
  const note = container.querySelector("[data-spending-uncategorized]")!;
  expect(note.textContent).toContain("$112 more has no category yet");
  expect(container.textContent).toContain("Nothing with a category yet this month.");
  act(() => note.querySelector("button")!.click());
  expect(onOpenUncategorized).toHaveBeenCalledTimes(1);
});
