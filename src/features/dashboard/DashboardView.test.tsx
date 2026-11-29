// @vitest-environment jsdom
//
// Dashboard order (UI review s6): the page's actions sit in the title row, "Ask the Vault" stays big
// and directly under the title (owner decision: it is NOT shrunk or moved), Customize is chosen from
// the Layout menu, and the Runway ring says what it is measuring against.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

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

import { DashboardView } from "./DashboardView";
import { startPrivacyMask } from "../../shared/lib/privacy";
import * as vendor from "../../askVault/common/vendor";
import { DEFAULT_LAYOUT, type WidgetId } from "../../shared/lib/dashboardLayout";
import type { Account, Transaction } from "../../shared/lib/types";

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

function props(over: Partial<Props> = {}): Props {
  return {
    accounts: [account({})],
    netWorthHistory: [],
    accountContributionDeltas: [],
    spendingThisMonth: [],
    report: null,
    recurring: [],
    recurringMatches: [],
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
    topCategoriesData: null,
    layoutWidgets: [...DEFAULT_LAYOUT],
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

it("editing current property value changes the net-worth headline without rewriting historical trend amounts", async () => {
  const history = [
    { month_label: "Sep 2026", as_of: "2026-09-30", value: "1000.00", cash: "1000.00", debt: "0.00", investments: "0.00" },
    { month_label: "Oct 2026", as_of: "2026-10-27", value: "1100.00", cash: "1100.00", debt: "0.00", investments: "0.00" },
  ];
  const base = props({ netWorthHistory: history, assetsTotal: 100, layoutWidgets: ["stat_net_worth", "trend_spending"] });
  await render(base);
  const axes = () => [...container.querySelectorAll('[data-widget-id="trend_spending"] .axis-label')].map(e => e.textContent);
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
  await render(props({ netWorthHistory: [], layoutWidgets: ["stat_net_worth", "trend_spending"] }));
  const card = container.querySelector('[data-widget-id="trend_spending"] .card')!;
  expect(card.textContent).not.toMatch(/NaN/);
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
    const next = pageTop.nextElementSibling as HTMLElement;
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
    expect(row.compareDocumentPosition(container.querySelector(".dashboard-stat-row")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Ask the Vault is no longer a separate card under the title row, and Safe to spend is not drawn twice.
    expect(container.querySelector(".page-top")!.nextElementSibling).not.toBe(container.querySelector(".ledger-qa-card"));
    expect(container.querySelectorAll('[data-widget-id="safe_to_spend"]')).toHaveLength(1);
    expect(container.querySelectorAll(".ledger-qa-card")).toHaveLength(1);
  });

  it("puts the Layout menu above the top row, as in the demo", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_FIRST }));
    const toolbar = container.querySelector(".dashboard-toolbar")!;
    expect(toolbar.compareDocumentPosition(hero()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelector(".page-top")!.nextElementSibling).toBe(toolbar);
  });

  it("keeps Ask the Vault a full card under the title when Safe to spend is on but not first", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: forecast, layoutWidgets: SAFE_NOT_FIRST }));
    expect(hero()).toBeNull();
    expect(container.querySelector(".page-top")!.nextElementSibling!.classList.contains("ledger-qa-card")).toBe(true);
  });

  it("keeps Ask the Vault a full card under the title when Safe to spend is off, even if it is first in the layout", async () => {
    await render(props({ safeToSpendEnabled: false, layoutWidgets: SAFE_FIRST }));
    expect(hero()).toBeNull();
    expect(container.querySelector('[data-widget-id="safe_to_spend"]')).toBeNull();
    expect(container.querySelector(".page-top")!.nextElementSibling!.classList.contains("ledger-qa-card")).toBe(true);
  });

  it("keeps Ask the Vault a full card when there is no forecast to show yet", async () => {
    await render(props({ safeToSpendEnabled: true, safeToSpendForecast: null, layoutWidgets: SAFE_FIRST }));
    expect(hero()).toBeNull();
    expect(container.querySelector(".page-top")!.nextElementSibling!.classList.contains("ledger-qa-card")).toBe(true);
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

    expect(p.onSetLayoutWidgets).toHaveBeenCalledTimes(1);
    expect((p.onSetLayoutWidgets as ReturnType<typeof vi.fn>).mock.calls[0][0][4]).toBe("safe_to_spend");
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

  it("lays the stat tiles out in the Dashboard's full-width row", async () => {
    await render(props());

    const row = container.querySelector(".stats.dashboard-stat-row")!;
    expect(row.querySelectorAll(".stat-hero")).toHaveLength(4);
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
  const ORDER: WidgetId[] = ["stat_net_worth", "stat_cash", "runway", "trend_spending"];
  const fire = (el: Element, type: string) => act(() => { el.dispatchEvent(new Event(type, { bubbles: true, cancelable: true })); });
  const item = (id: string) => container.querySelector<HTMLElement>(`[data-widget-id="${id}"]`)!;
  const status = () => container.querySelector<HTMLElement>("[data-layout-announcer]");

  it("shows a grip on every widget while customizing, and none otherwise", async () => {
    await render(props({ layoutWidgets: ORDER }));
    expect(container.querySelectorAll(".dashboard-widget-grip")).toHaveLength(0);
    chooseLayoutOption("Customize");
    expect(container.querySelectorAll(".dashboard-widget-grip").length).toBe(ORDER.length);
    expect(container.querySelector(".dashboard-widget-grip")!.getAttribute("title")).toBe("Drag to move");
  });

  it("marks only the widget under the pointer as the drop spot, and clears it when the drag ends", async () => {
    await render(props({ layoutWidgets: ORDER }));
    chooseLayoutOption("Customize");
    fire(item("stat_net_worth"), "dragstart");
    fire(item("stat_cash"), "dragover");
    expect(item("stat_cash").classList.contains("dashboard-drop-target")).toBe(true);
    expect(item("stat_net_worth").classList.contains("dashboard-drop-target")).toBe(false);
    expect(item("stat_net_worth").classList.contains("dashboard-widget-dragging")).toBe(true);
    fire(item("stat_net_worth"), "dragend");
    expect(container.querySelector(".dashboard-drop-target")).toBeNull();
    expect(container.querySelector(".dashboard-widget-dragging")).toBeNull();
  });

  it("says where a widget went after a drop, and does nothing when the drag is cancelled", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    expect(status()!.textContent).toBe("");
    fire(item("runway"), "dragstart");
    fire(item("runway"), "dragend");
    expect(p.onSetLayoutWidgets).not.toHaveBeenCalled();
    expect(status()!.textContent).toBe("");
    fire(item("trend_spending"), "dragstart");
    fire(item("stat_net_worth"), "drop");
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["trend_spending", "stat_net_worth", "stat_cash", "runway"]);
    expect(status()!.textContent).toBe("Moved Trend & spending to position 1 of 4.");
  });

  it("counts only the widgets on screen when it says a position (Safe to spend is hidden by default)", async () => {
    const layout: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway", "trend_spending"];
    await render(props({ layoutWidgets: layout, safeToSpendEnabled: false }));
    chooseLayoutOption("Customize");
    fire(item("trend_spending"), "dragstart");
    fire(item("stat_net_worth"), "drop");
    expect(status()!.textContent).toBe("Moved Trend & spending to position 1 of 3.");
  });

  it("clears the spoken message when customizing ends", async () => {
    await render(props({ layoutWidgets: ORDER }));
    chooseLayoutOption("Customize");
    fire(item("runway"), "dragstart");
    fire(item("stat_net_worth"), "drop");
    expect(status()!.textContent).not.toBe("");
    chooseLayoutOption("Done customizing");
    chooseLayoutOption("Customize");
    expect(status()!.textContent).toBe("");
  });

  it("says where a widget went after an arrow move", async () => {
    const p = props({ layoutWidgets: ORDER });
    await render(p);
    chooseLayoutOption("Customize");
    const down = item("stat_cash").querySelector<HTMLButtonElement>('button[aria-label="Move down"]')!;
    act(() => down.click());
    expect(p.onSetLayoutWidgets).toHaveBeenCalledWith(["stat_net_worth", "runway", "stat_cash", "trend_spending"]);
    expect(status()!.textContent).toBe("Moved Cash to position 3 of 4.");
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

  it("shows no runway card, as before, when there is history but no spending at all", async () => {
    await render(props({ avgMonthlySpend: "0", enoughHistory: true }));
    expect(container.querySelector(".runway-card")).toBeNull();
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
    expect(container.querySelector(".stats.dashboard-stat-row")!.parentElement!.contains(note())).toBe(true);
    expect(container.querySelector('[data-widget-id="stat_cash"]')!.textContent).toContain("$112.00");
  });
});

describe('Pinned Net worth by member table', () => {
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

describe("Links into pages with tabs (VS-31 step 3)", () => {
  const link = (label: string) =>
    [...container.querySelectorAll<HTMLElement>(".clickable-row")].find(el => el.textContent?.includes(label))!;
  const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); };

  it('"View Cash Flow →" on Top merchants opens Cash Flow on Look at one month', async () => {
    const p = props({ layoutWidgets: ["top_merchants"] });
    await render(p);
    await click(link("View Cash Flow"));
    expect(p.onOpenCashFlow).toHaveBeenCalledWith("one-month");
  });

  it('"Open payoff planner →" opens Cash Flow on Debt payoff', async () => {
    const p = props({ layoutWidgets: ["debt_payoff"] });
    await render(p);
    await click(link("Open payoff planner"));
    expect(p.onOpenCashFlow).toHaveBeenCalledWith("debt");
  });

  it('"View Reports →" on Net worth by member opens Reports on Tags and people', async () => {
    const p = props({ layoutWidgets: ["net_worth_by_member"] });
    await render(p);
    await click(link("View Reports"));
    expect(p.onOpenReports).toHaveBeenCalledWith("people");
  });

  it('"View Investments →" on Allocation opens Investments on Mix and targets', async () => {
    const p = props({ layoutWidgets: ["allocation"] });
    await render(p);
    await click(link("View Investments"));
    expect(p.onOpenInvestments).toHaveBeenCalledWith("mix");
  });

  it("the pinned investment account widget still opens Investments on its first tab", async () => {
    const holding = { id: 1, account_id: 9, account_name: "Brokerage", symbol: "VTI", name: "Total market", shares: "1", price: "100.00", cost_basis: "90.00", asset_class: "US Stocks", value: "100.00", gain_loss: "10.00", prev_close: null, day_gain_loss: null };
    const p = props({ layoutWidgets: ["investment:Brokerage" as WidgetId], holdings: [holding] });
    await render(p);
    await click(link("View in Investments"));
    expect(p.onOpenInvestments).toHaveBeenCalledWith();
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
