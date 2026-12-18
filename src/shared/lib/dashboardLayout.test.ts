// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { invoke } from "@tauri-apps/api/core";

import {
  DEFAULT_LAYOUT,
  LAYOUT_PRESETS,
  OLD_DEFAULT_LAYOUT_V1,
  OLD_DEFAULT_LAYOUT_V2,
  OLD_DEFAULT_LAYOUT_V3,
  STAT_WIDGET_IDS,
  WIDGET_CATALOG,
  accountWidgetId,
  bucketWidgetId,
  cardWidth,
  cardWidthRules,
  investmentWidgetId,
  loadCustomLayoutPresets,
  loadDashboard,
  openDashboard,
  matchingLayoutPreset,
  parseWidgetId,
  renameCategoryWatch,
  renameCategoryWatchInPresets,
  renameCategoryWatchWidths,
  saveCustomLayoutPresets,
  saveDashboard,
  upgradeLayoutIds,
  watchWidgetId,
  CARDS_WITH_DETAIL,
  cardDetail,
  type CardDetails,
  type CardWidths,
  type WidgetId,
} from "./dashboardLayout";

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

// Most older tests only care about the order of the cards.
const loadDashboardLayout = async () => (await loadDashboard()).widgets;
const saveDashboardLayout = (widgets: WidgetId[], generation = 1) => saveDashboard(widgets, {}, Promise.resolve(generation));

/** A profile's UI state, one value per key. Returns the live map and the keys written, in order. */
function uiState(initial: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(initial).map(([key, value]) => [key, typeof value === "string" ? value : JSON.stringify(value)]));
  const writes: string[] = [];
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "get_current_generation") return 1;
    const { key, value } = (args ?? {}) as { key: string; value?: string };
    if (cmd === "set_profile_ui_state") {
      writes.push(key);
      values.set(key, value!);
      return undefined;
    }
    return values.get(key) ?? null;
  });
  return { values, writes };
}

describe("WIDGET_CATALOG / DEFAULT_LAYOUT", () => {
  it("lists the 4 stat cards as their own core widgets", () => {
    for (const id of STAT_WIDGET_IDS) {
      const entry = WIDGET_CATALOG.find((w) => w.id === id);
      expect(entry?.group).toBe("core");
    }
  });

  it("puts the 4 stat cards right after Safe to spend in the default layout, in net worth/cash/debt/investments order", () => {
    expect(DEFAULT_LAYOUT.slice(1, 5)).toEqual(["stat_net_worth", "stat_cash", "stat_debt", "stat_investments"]);
  });

  it("includes the 4 stat cards in every preset", () => {
    for (const preset of Object.values(LAYOUT_PRESETS)) {
      for (const id of STAT_WIDGET_IDS) {
        expect(preset).toContain(id);
      }
    }
  });
});

describe("the 1.3.0 Dashboard order (money first, To do next)", () => {
  it("puts Safe to spend first (beside Ask the Vault), then the stat tiles, To do and Runway (VS-149)", () => {
    expect(DEFAULT_LAYOUT).toEqual([
      "safe_to_spend",
      "stat_net_worth",
      "stat_cash",
      "stat_debt",
      "stat_investments",
      "needs_a_look",
      "insights",
      "runway",
      "net_worth_trend",
      "spending_this_month",
      "month_budget",
      "upcoming_bills",
      "recent_transactions",
      "goals_overview",
    ]);
  });

  it("keeps the pre-1.3.0 default as OLD_DEFAULT_LAYOUT_V1, so it can be recognized on load", () => {
    expect(OLD_DEFAULT_LAYOUT_V1).toEqual([
      "stat_net_worth",
      "stat_cash",
      "stat_debt",
      "stat_investments",
      "runway",
      "safe_to_spend",
      "needs_a_look",
      "trend_spending",
      "budget_bills",
      "recent_transactions",
    ]);
  });

  it("moves someone who never customized (saved layout is exactly the old default) to the new order", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd, args) =>
      cmd === "get_profile_ui_state" && (args as { key: string }).key === "dashboard_layout"
        ? JSON.stringify(OLD_DEFAULT_LAYOUT_V1)
        : null,
    );

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("moves the pre-split 'stats' form of the old default to the new order too", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd, args) =>
      cmd === "get_profile_ui_state" && (args as { key: string }).key === "dashboard_layout"
        ? JSON.stringify(["stats", ...OLD_DEFAULT_LAYOUT_V1.slice(4)])
        : null,
    );

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("does not write the moved order back on load (the next save persists it)", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_profile_ui_state" ? JSON.stringify(OLD_DEFAULT_LAYOUT_V1) : null));

    await loadDashboardLayout();

    expect(invoke).not.toHaveBeenCalledWith("set_profile_ui_state", expect.anything());
  });

  it("leaves a custom order exactly as saved", async () => {
    const custom: WidgetId[] = ["recent_transactions", "stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "runway"];
    vi.mocked(invoke).mockResolvedValue(JSON.stringify(custom));

    expect(await loadDashboardLayout()).toEqual(custom);
  });

  it("leaves the old order alone when it is one of the person's own named layouts", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd !== "get_profile_ui_state") return null;
      const key = (args as { key: string }).key;
      if (key === "dashboard_layout") return JSON.stringify(OLD_DEFAULT_LAYOUT_V1);
      if (key === "dashboard_custom_layouts") return JSON.stringify([{ name: "My usual", widgets: OLD_DEFAULT_LAYOUT_V1 }]);
      return null;
    });

    expect(await loadDashboardLayout()).toEqual(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V1, true));
  });

  it("an order that only differs by one widget from the old default is a custom order, kept as saved", async () => {
    const almost = OLD_DEFAULT_LAYOUT_V1.filter((id) => id !== "recent_transactions");
    vi.mocked(invoke).mockResolvedValue(JSON.stringify(almost));

    expect(await loadDashboardLayout()).toEqual(upgradeLayoutIds(almost, true));
  });

  it("still names the new order 'default' in the Layout menu", () => {
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, {})).toBe("default");
    expect(matchingLayoutPreset(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V1, true), {})).toBe("custom");
  });
});

describe("the Savings goals card (VS-31 F6)", () => {
  const savedLayout = (layout: readonly string[], named: { name: string; widgets: readonly string[] }[] = []) =>
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd !== "get_profile_ui_state") return null;
      const key = (args as { key: string }).key;
      if (key === "dashboard_layout") return JSON.stringify(layout);
      if (key === "dashboard_custom_layouts") return JSON.stringify(named);
      return null;
    });

  it("is a core widget named Savings goals, so it can be added from Add widget", () => {
    expect(WIDGET_CATALOG.find((w) => w.id === "goals_overview")).toEqual({ id: "goals_overview", label: "Savings goals", group: "core", source: "Goals" });
  });

  it("comes last in the default layout, after Recent transactions", () => {
    expect(DEFAULT_LAYOUT.slice(-2)).toEqual(["recent_transactions", "goals_overview"]);
  });

  it("keeps the 1.3.0 default (without the card) as OLD_DEFAULT_LAYOUT_V2", () => {
    expect(OLD_DEFAULT_LAYOUT_V2).toEqual(OLD_DEFAULT_LAYOUT_V3.filter((id) => id !== "goals_overview"));
  });

  it("gives someone who never customized the 1.3.0 Dashboard the new default, with the card", async () => {
    savedLayout(OLD_DEFAULT_LAYOUT_V2);
    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("gives someone still on the pre-1.3.0 default the new default too", async () => {
    savedLayout(OLD_DEFAULT_LAYOUT_V1);
    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("leaves the 1.3.0 order alone when it is one of the person's own named layouts", async () => {
    savedLayout(OLD_DEFAULT_LAYOUT_V2, [{ name: "Mine", widgets: OLD_DEFAULT_LAYOUT_V2 }]);
    expect(await loadDashboardLayout()).toEqual(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V2, true));
  });

  it("does not add the card to a customized layout", async () => {
    const custom: WidgetId[] = ["stat_net_worth", "recent_transactions", "runway"];
    savedLayout(custom);
    expect(await loadDashboardLayout()).toEqual(custom);
  });

  it("keeps the card in a saved layout and in a named layout", async () => {
    const withGoals: WidgetId[] = ["goals_overview", "stat_net_worth"];
    savedLayout(withGoals, [{ name: "Goals first", widgets: withGoals }]);
    expect(await loadDashboardLayout()).toEqual(withGoals);
    expect(await loadCustomLayoutPresets()).toEqual([{ name: "Goals first", widgets: withGoals }]);
  });

  it("names a layout that is exactly the 1.3.0 order a custom layout in the Layout menu", () => {
    expect(matchingLayoutPreset(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V2, true), {})).toBe("custom");
  });
});

describe("Safe to spend moves to the top of the default (VS-149)", () => {
  const savedLayout = (layout: readonly string[], named: { name: string; widgets: readonly string[] }[] = []) =>
    vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
      const key = (args as { key: string }).key;
      if (key === "dashboard_layout") return JSON.stringify(layout);
      if (key === "dashboard_custom_layouts") return JSON.stringify(named);
      return null;
    });

  it("keeps the previous default (Safe to spend after To do) as OLD_DEFAULT_LAYOUT_V3", () => {
    expect(OLD_DEFAULT_LAYOUT_V3).toEqual([
      "stat_net_worth",
      "stat_cash",
      "stat_debt",
      "stat_investments",
      "needs_a_look",
      "safe_to_spend",
      "runway",
      "trend_spending",
      "budget_bills",
      "recent_transactions",
      "goals_overview",
    ]);
  });

  it("gives someone still on the previous default the new default", async () => {
    savedLayout(OLD_DEFAULT_LAYOUT_V3);
    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("leaves the previous order alone when it is one of the person's own named layouts", async () => {
    savedLayout(OLD_DEFAULT_LAYOUT_V3, [{ name: "Mine", widgets: OLD_DEFAULT_LAYOUT_V3 }]);
    expect(await loadDashboardLayout()).toEqual(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V3, true));
  });

  it("names a layout that is exactly the previous order a custom layout in the Layout menu", () => {
    expect(matchingLayoutPreset(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V3, true), {})).toBe("custom");
  });

  it("does not move Safe to spend for someone who arranged their own Dashboard", async () => {
    const mine: WidgetId[] = ["stat_net_worth", "safe_to_spend", "recent_transactions"];
    savedLayout(mine);
    expect(await loadDashboardLayout()).toEqual(mine);
  });
});

describe("loadDashboardLayout", () => {
  it("keeps a layout the person emptied, but gives the default to a list of cards this build does not know", async () => {
    uiState({ dashboard_layout: [] });
    expect(await loadDashboardLayout()).toEqual([]);
    uiState({ dashboard_layout: ["no_such_card", 7] });
    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("returns the default layout when nothing is saved", async () => {
    vi.mocked(invoke).mockResolvedValue(null);

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
    expect(invoke).toHaveBeenCalledWith("get_profile_ui_state", { key: "dashboard_layout" });
  });

  it("expands a legacy combined 'stats' entry into the 4 new ids, in place", async () => {
    uiState({ dashboard_layout: ["needs_a_look", "stats", "runway"] });

    expect(await loadDashboardLayout()).toEqual([
      "needs_a_look",
      "insights",
      "stat_net_worth",
      "stat_cash",
      "stat_debt",
      "stat_investments",
      "runway",
    ]);
  });

  it("drops unrecognized ids and falls back to default if nothing valid remains", async () => {
    vi.mocked(invoke).mockResolvedValue(JSON.stringify(["not_a_real_widget"]));

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("falls back to default on a corrupt/unreadable value instead of throwing", async () => {
    vi.mocked(invoke).mockRejectedValue(new Error("PROFILE_LOCKED: This profile is locked."));

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
  });

  it("saves through set_profile_ui_state with the generation it is given", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? 7 : undefined));

    await saveDashboardLayout(["stat_debt", "stat_cash", "recent_transactions"], 7);

    expect(invoke).toHaveBeenCalledWith("set_profile_ui_state", {
      key: "dashboard_layout",
      value: JSON.stringify(["stat_debt", "stat_cash", "recent_transactions"]),
      expectedGeneration: 7,
    });
  });

  it("saving never lands in localStorage — the whole point of the move to the backend", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? 1 : undefined));
    localStorage.clear();

    await saveDashboardLayout([accountWidgetId(1), investmentWidgetId("Brokerage")]);

    expect(localStorage.getItem("meadow-dashboard-layout")).toBeNull();
  });
});

describe("parameterized widget ids", () => {
  it("builds and parses an account widget id", () => {
    expect(accountWidgetId(7)).toBe("account:7");
    expect(parseWidgetId("account:7")).toEqual({ kind: "account", targetId: 7 });
  });

  it("builds and parses a bucket widget id", () => {
    expect(bucketWidgetId(3)).toBe("bucket:3");
    expect(parseWidgetId("bucket:3")).toEqual({ kind: "bucket", targetId: 3 });
  });

  it("builds and parses an investment widget id, keyed by account name", () => {
    expect(investmentWidgetId("Brokerage")).toBe("investment:Brokerage");
    expect(parseWidgetId("investment:Brokerage")).toEqual({ kind: "investment", accountName: "Brokerage" });
  });

  it("parses a fixed catalog id as 'fixed'", () => {
    expect(parseWidgetId("stat_cash")).toEqual({ kind: "fixed", id: "stat_cash" });
  });

  it("survives a round trip through loadDashboardLayout/saveDashboardLayout", async () => {
    uiState();

    await saveDashboardLayout(["stat_cash", accountWidgetId(7), bucketWidgetId(3), investmentWidgetId("Brokerage")]);

    expect(await loadDashboardLayout()).toEqual(["stat_cash", "account:7", "bucket:3", "investment:Brokerage"]);
  });

  it("keeps watch tiles (VS-46) through a save and load, and drops a malformed one", async () => {
    uiState();
    const watches = [watchWidgetId("category", "Coffee"), watchWidgetId("tag", "treat"), watchWidgetId("store", "amazon"), watchWidgetId("filter", "Trips: 2026")];

    await saveDashboardLayout(["stat_cash", ...watches, "watch:budget:x" as WidgetId, "watch:tag:" as WidgetId]);

    expect(await loadDashboardLayout()).toEqual(["stat_cash", ...watches]);
  });

  it("moves a category watch in the user's own saved layouts too, saving only when one changed", async () => {
    let stored: string | null = JSON.stringify([
      { name: "Mine", widgets: ["stat_cash", watchWidgetId("category", "Coffee")] },
      { name: "Other", widgets: ["stat_cash"] },
    ]);
    const saves: string[] = [];
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "get_current_generation") return 1;
      if (cmd === "set_profile_ui_state") {
        stored = (args as { value: string }).value;
        saves.push(stored);
        return undefined;
      }
      if (cmd === "get_profile_ui_state") return stored;
      return undefined;
    });

    await renameCategoryWatchInPresets("Coffee", "Cafes", Promise.resolve(1));
    expect(await loadCustomLayoutPresets()).toEqual([
      { name: "Mine", widgets: ["stat_cash", "watch:category:Cafes"] },
      { name: "Other", widgets: ["stat_cash"] },
    ]);
    await renameCategoryWatchInPresets("Tea", "Herbal tea", Promise.resolve(1));
    expect(saves).toHaveLength(1);
  });

  it("moves a category watch to the category's new name, and drops it when that name is already watched", () => {
    const coffee = watchWidgetId("category", "Coffee"), cafes = watchWidgetId("category", "Cafes");
    expect(renameCategoryWatch(["stat_cash", coffee], "Coffee", "Cafes")).toEqual(["stat_cash", cafes]);
    expect(renameCategoryWatch([coffee, cafes], "Coffee", "Cafes")).toEqual([cafes]);
    const untouched: WidgetId[] = ["stat_cash", watchWidgetId("tag", "Coffee")];
    expect(renameCategoryWatch(untouched, "Coffee", "Cafes")).toBe(untouched);
  });
});

describe("matchingLayoutPreset", () => {
  it("matches the default preset with the new per-stat ids", () => {
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, {})).toBe("default");
  });

  it("reports 'custom' once the arrangement diverges from every preset", () => {
    expect(matchingLayoutPreset(["stat_net_worth", "runway"], {})).toBe("custom");
  });

  it("matches a saved custom preset, returned as custom:<name>", () => {
    const widgets: WidgetId[] = ["stat_net_worth", "runway"];
    expect(matchingLayoutPreset(widgets, {}, [{ name: "My Report", widgets }])).toBe("custom:My Report");
  });

  it("still reports 'custom' when the arrangement matches no saved preset by name", () => {
    const widgets: WidgetId[] = ["stat_net_worth", "runway"];
    expect(matchingLayoutPreset(widgets, {}, [{ name: "Other", widgets: ["stat_cash"] }])).toBe("custom");
  });
});

describe("loadCustomLayoutPresets / saveCustomLayoutPresets", () => {
  it("returns an empty list when nothing is saved", async () => {
    vi.mocked(invoke).mockResolvedValue(null);

    expect(await loadCustomLayoutPresets()).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("get_profile_ui_state", { key: "dashboard_custom_layouts" });
  });

  it("round-trips a saved custom preset", async () => {
    uiState();
    const presets = [{ name: "Weekly check-in", widgets: ["stat_net_worth", "runway"] as WidgetId[] }];

    await saveCustomLayoutPresets(presets, Promise.resolve(1));

    expect(await loadCustomLayoutPresets()).toEqual(presets);
  });

  it("drops unrecognized widget ids from a saved preset, and drops the whole preset if nothing valid remains", async () => {
    vi.mocked(invoke).mockResolvedValue(
      JSON.stringify([
        { name: "Half valid", widgets: ["stat_cash", "not_a_real_widget"] },
        { name: "All invalid", widgets: ["not_a_real_widget"] },
      ]),
    );

    expect(await loadCustomLayoutPresets()).toEqual([{ name: "Half valid", widgets: ["stat_cash"] }]);
  });

  it("ignores malformed entries instead of throwing", async () => {
    vi.mocked(invoke).mockResolvedValue(JSON.stringify("not an array"));

    expect(await loadCustomLayoutPresets()).toEqual([]);
  });

  it("saving never lands in localStorage", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? 1 : undefined));
    localStorage.clear();

    await saveCustomLayoutPresets([{ name: "Weekly", widgets: ["runway"] }], Promise.resolve(1));

    expect(localStorage.getItem("meadow-dashboard-custom-layouts")).toBeNull();
  });
});

// VS-114 / VS-116: the combined cards are split, and layouts saved before that survive the upgrade.
describe("splitting the combined cards", () => {
  // Today's three built-in presets, copied before the split.
  const OLD_PRESETS = {
    default: ["safe_to_spend", "stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "needs_a_look", "runway", "trend_spending", "budget_bills", "recent_transactions", "goals_overview"],
    bills_focus: ["stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "safe_to_spend", "needs_a_look", "budget_bills", "debt_payoff", "recent_transactions"],
    investor_focus: ["stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "trend_spending", "allocation", "net_worth_by_member", "runway"],
  };
  const MARKED = { version: 2, cards: {} };

  it("names the five new cards, and no longer offers the two combined ones", () => {
    const labels = Object.fromEntries(WIDGET_CATALOG.map((w) => [w.id, w.label]));
    expect(labels).toMatchObject({ net_worth_trend: "Net worth trend", spending_this_month: "Spending so far", month_budget: "This month's budget", upcoming_bills: "Upcoming bills", insights: "Insights" });
    expect(Object.keys(labels)).not.toContain("trend_spending");
    expect(Object.keys(labels)).not.toContain("budget_bills");
  });

  it("has the three presets the plan lists", () => {
    expect(LAYOUT_PRESETS.default).toEqual(["safe_to_spend", "stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "needs_a_look", "insights", "runway", "net_worth_trend", "spending_this_month", "month_budget", "upcoming_bills", "recent_transactions", "goals_overview"]);
    expect(LAYOUT_PRESETS.bills_focus).toEqual(["stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "safe_to_spend", "needs_a_look", "insights", "month_budget", "upcoming_bills", "debt_payoff", "recent_transactions"]);
    expect(LAYOUT_PRESETS.investor_focus).toEqual(["stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "net_worth_trend", "spending_this_month", "allocation", "net_worth_by_member", "runway"]);
  });

  for (const key of ["default", "bills_focus", "investor_focus"] as const) {
    it(`loads the old ${key} preset as the new one of the same name`, async () => {
      expect(upgradeLayoutIds(OLD_PRESETS[key], true)).toEqual(LAYOUT_PRESETS[key]);
      uiState({ dashboard_layout: OLD_PRESETS[key] });
      const loaded = await loadDashboard();
      expect(loaded.widgets).toEqual(LAYOUT_PRESETS[key]);
      expect(matchingLayoutPreset(loaded.widgets, loaded.widths)).toBe(key);
    });
  }

  // Net worth trend and Spending sat side by side in one card; at two thirds the trend leaves no room for a half card.
  it("makes the split trend card half width, so it still fits beside a half card", async () => {
    uiState({ dashboard_layout: ["stat_cash", "stat_net_worth", "needs_a_look", "budget_bills", "trend_spending", "recent_transactions"] });
    const loaded = await loadDashboard();
    expect(loaded.widgets).toEqual(["stat_cash", "stat_net_worth", "needs_a_look", "insights", "month_budget", "upcoming_bills", "net_worth_trend", "spending_this_month", "recent_transactions"]);
    expect(loaded.widths).toEqual({ net_worth_trend: 6 });
  });

  it("leaves the split trend card two thirds wide where exactly that room is free beside it", async () => {
    uiState({ dashboard_layout: ["needs_a_look", "runway", "trend_spending"] });
    // To do and Insights fill a row; Runway takes a third of the next, and the trend the other two.
    expect((await loadDashboard()).widths).toEqual({});
  });

  it("keeps a width already saved for the trend card, and does not narrow one that was never combined", async () => {
    uiState({ dashboard_layout: ["trend_spending"], dashboard_card_settings: { version: 2, cards: { net_worth_trend: { width: 12 } } } });
    expect((await loadDashboard()).widths).toEqual({ net_worth_trend: 12 });
    uiState({ dashboard_layout: ["net_worth_trend", "spending_this_month"], dashboard_card_settings: MARKED });
    expect((await loadDashboard()).widths).toEqual({});
  });

  it("gives the person's own saved layouts the same half-width trend", async () => {
    uiState({ dashboard_custom_layouts: [{ name: "Before", widgets: ["trend_spending"] }, { name: "After", version: 2, widgets: ["net_worth_trend"] }] });
    expect(await loadCustomLayoutPresets()).toEqual([
      { name: "Before", widgets: ["net_worth_trend", "spending_this_month"], widths: { net_worth_trend: 6 } },
      { name: "After", widgets: ["net_worth_trend"] },
    ]);
  });

  it("replaces each combined card in place, without duplicating a card already there", async () => {
    uiState({ dashboard_layout: ["upcoming_bills", "trend_spending", "runway", "budget_bills", "net_worth_trend"] });
    expect(await loadDashboardLayout()).toEqual(["upcoming_bills", "net_worth_trend", "spending_this_month", "runway", "month_budget"]);
  });

  it("adds Insights right after To do for a layout with no version marker", async () => {
    uiState({ dashboard_layout: ["runway", "needs_a_look", "stat_cash"] });
    expect(await loadDashboardLayout()).toEqual(["runway", "needs_a_look", "insights", "stat_cash"]);
  });

  it("does not add Insights when the marker says version 2", async () => {
    uiState({ dashboard_layout: ["runway", "needs_a_look"], dashboard_card_settings: MARKED });
    expect(await loadDashboardLayout()).toEqual(["runway", "needs_a_look"]);
  });

  it("does not add Insights to a layout without To do", async () => {
    uiState({ dashboard_layout: ["runway", "budget_bills"] });
    expect(await loadDashboardLayout()).toEqual(["runway", "month_budget", "upcoming_bills"]);
  });

  it("brings Insights back when an older build wrote the layout after the marker (old card ids are in it)", async () => {
    uiState({ dashboard_layout: ["needs_a_look", "budget_bills"], dashboard_card_settings: MARKED });
    expect(await loadDashboardLayout()).toEqual(["needs_a_look", "insights", "month_budget", "upcoming_bills"]);
  });

  it("gives the same result after a save, and keeps Insights removed once removed", async () => {
    const state = uiState({ dashboard_layout: ["needs_a_look", "trend_spending"] });
    const first = await loadDashboard();
    await saveDashboard(first.widgets, first.widths, Promise.resolve(1));
    expect(await loadDashboard()).toEqual(first);

    await saveDashboard(first.widgets.filter((id) => id !== "insights"), first.widths, Promise.resolve(1));
    expect(await loadDashboardLayout()).toEqual(["needs_a_look", "net_worth_trend", "spending_this_month"]);
    expect(state.values.get("dashboard_card_settings")).toBe(JSON.stringify({ version: 2, cards: { net_worth_trend: { width: 6 } } }));
  });

  it("checks for an untouched old default on the saved list as it is, not on the split one", async () => {
    // Already split by the person (no combined ids left): theirs, even though it matches an old default expanded.
    const mine = upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V1, true);
    uiState({ dashboard_layout: mine, dashboard_card_settings: MARKED });
    expect(await loadDashboardLayout()).toEqual(mine);
  });

  it("keeps an old default the person named, also after their saved layouts were rewritten in the new form", async () => {
    uiState({ dashboard_layout: OLD_DEFAULT_LAYOUT_V3 });
    await saveCustomLayoutPresets([{ name: "Mine", widgets: upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V3, true) }], Promise.resolve(1));
    const stored = (await vi.mocked(invoke)("get_profile_ui_state", { key: "dashboard_custom_layouts" })) as string;
    uiState({ dashboard_layout: OLD_DEFAULT_LAYOUT_V3, dashboard_custom_layouts: stored });
    expect(await loadDashboardLayout()).toEqual(upgradeLayoutIds(OLD_DEFAULT_LAYOUT_V3, true));
  });

  it("upgrades a saved layout of the person's own: Insights only when it has no version", async () => {
    uiState({
      dashboard_custom_layouts: [
        { name: "Before", widgets: ["needs_a_look", "budget_bills"] },
        { name: "After", version: 2, widgets: ["needs_a_look", "upcoming_bills"] },
        { name: "Older build wrote it", version: 2, widgets: ["needs_a_look", "trend_spending"] },
      ],
    });
    expect((await loadCustomLayoutPresets()).map((p) => p.widgets)).toEqual([
      ["needs_a_look", "insights", "month_budget", "upcoming_bills"],
      ["needs_a_look", "upcoming_bills"],
      ["needs_a_look", "insights", "net_worth_trend", "spending_this_month"],
    ]);
  });

  it("writes the version marker on every saved layout", async () => {
    const state = uiState();
    await saveCustomLayoutPresets([{ name: "Mine", widgets: ["needs_a_look"] }], Promise.resolve(1));
    expect(JSON.parse(state.values.get("dashboard_custom_layouts")!)).toEqual([{ name: "Mine", widgets: ["needs_a_look"], version: 2 }]);
    expect((await loadCustomLayoutPresets())[0].widgets).toEqual(["needs_a_look"]);
  });
});

describe("card widths", () => {
  it("has the default and allowed widths for every kind of card", () => {
    const table: [WidgetId, number, number[]][] = [
      ...STAT_WIDGET_IDS.map((id): [WidgetId, number, number[]] => [id, 3, [3, 4, 6]]),
      ["safe_to_spend", 12, [4, 6, 8, 12]],
      ["needs_a_look", 6, [4, 6, 8, 12]],
      ["insights", 6, [4, 6, 8, 12]],
      ["runway", 4, [4, 6, 12]],
      ["net_worth_trend", 8, [6, 8, 12]],
      ["spending_this_month", 6, [4, 6, 8, 12]],
      ["month_budget", 6, [4, 6, 8, 12]],
      ["upcoming_bills", 6, [4, 6, 8, 12]],
      ["recent_transactions", 6, [4, 6, 8, 12]],
      ["goals_overview", 6, [4, 6, 8, 12]],
      ["top_merchants", 6, [4, 6, 8, 12]],
      ["allocation", 6, [4, 6, 8, 12]],
      ["net_worth_by_member", 6, [4, 6, 8, 12]],
      ["debt_payoff", 6, [6, 8, 12]],
      ["account:1", 4, [3, 4, 6]],
      ["bucket:1", 4, [3, 4, 6]],
      ["investment:Brokerage", 4, [3, 4, 6]],
      ["watch:tag:treat", 4, [3, 4, 6]],
    ];
    for (const [id, initial, allowed] of table) expect([id, cardWidthRules(id)]).toEqual([id, { initial, allowed }]);
  });

  it("reads a width the card does not allow as its default", () => {
    expect(cardWidth("runway", { runway: 6 })).toBe(6);
    expect(cardWidth("runway", { runway: 8 })).toBe(4);
    expect(cardWidth("runway", {})).toBe(4);
  });

  it("saves the layout first, then the marked card settings, with only non-default widths of cards in the layout", async () => {
    const state = uiState();
    await saveDashboard(["runway", "insights", "debt_payoff"], { runway: 6, insights: 6, debt_payoff: 4, "account:9": 3 }, Promise.resolve(1));
    expect(state.writes).toEqual(["dashboard_layout", "dashboard_card_settings"]);
    expect(JSON.parse(state.values.get("dashboard_card_settings")!)).toEqual({ version: 2, cards: { runway: { width: 6 } } });
    expect(await loadDashboard()).toEqual({ widgets: ["runway", "insights", "debt_payoff"], widths: { runway: 6 }, details: {} });
  });

  it("writes the card settings with the same generation as the layout", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? 7 : undefined));
    await saveDashboard(["runway"], {}, Promise.resolve(7));
    expect(invoke).toHaveBeenCalledWith("set_profile_ui_state", { key: "dashboard_card_settings", value: JSON.stringify({ version: 2, cards: {} }), expectedGeneration: 7 });
    expect(vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "get_current_generation")).toHaveLength(0);
  });

  it("drops saved widths for cards not in the layout or with a value the card does not allow", async () => {
    uiState({ dashboard_layout: ["runway", "insights"], dashboard_card_settings: { version: 2, cards: { runway: { width: 3 }, insights: { width: 12 }, "account:9": { width: 3 } } } });
    expect((await loadDashboard()).widths).toEqual({ insights: 12 });
  });

  it("keeps the order and gives default widths when the card settings cannot be read", async () => {
    for (const bad of ["{not json", "null", "[1]", JSON.stringify({ version: 2, cards: null }), JSON.stringify({ version: 2, cards: { runway: null } })]) {
      uiState({ dashboard_layout: ["needs_a_look", "runway"], dashboard_card_settings: bad });
      expect(await loadDashboard()).toEqual({ widgets: ["needs_a_look", "runway"], widths: {}, details: {} });
    }
    vi.mocked(invoke).mockImplementation(async (_cmd, args) => {
      if ((args as { key: string }).key === "dashboard_card_settings") throw new Error("nope");
      return (args as { key: string }).key === "dashboard_layout" ? JSON.stringify(["needs_a_look", "runway"]) : null;
    });
    expect(await loadDashboard()).toEqual({ widgets: ["needs_a_look", "runway"], widths: {}, details: {}, readFailed: true });
  });

  it("moves a category watch's width with it, and drops it when the new name is already watched", async () => {
    const coffee = watchWidgetId("category", "Coffee"), cafes = watchWidgetId("category", "Cafes");
    expect(renameCategoryWatchWidths([coffee], { [coffee]: 6 } as CardWidths, "Coffee", "Cafes")).toEqual({ [cafes]: 6 });
    expect(renameCategoryWatchWidths([coffee, cafes], { [coffee]: 6, [cafes]: 3 } as CardWidths, "Coffee", "Cafes")).toEqual({ [cafes]: 3 });
    uiState({ dashboard_custom_layouts: [{ name: "Mine", version: 2, widgets: [coffee], widths: { [coffee]: 6 } }] });
    await renameCategoryWatchInPresets("Coffee", "Cafes", Promise.resolve(1));
    expect(await loadCustomLayoutPresets()).toEqual([{ name: "Mine", widgets: [cafes], widths: { [cafes]: 6 } }]);
  });

  it("matches a built-in preset only while none of its cards has its own width", () => {
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, {})).toBe("default");
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, { runway: 6 })).toBe("custom");
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, { "account:9": 3 })).toBe("default");
  });

  it("matches a saved layout of the person's own by the widths the cards actually get", () => {
    const widgets: WidgetId[] = ["stat_cash", "runway"];
    const wide = { name: "Wide", widgets, widths: { runway: 12 as const } };
    const plain = { name: "Plain", widgets };
    expect(matchingLayoutPreset(widgets, { runway: 12 }, [plain, wide])).toBe("custom:Wide");
    expect(matchingLayoutPreset(widgets, { runway: 4 }, [wide, plain])).toBe("custom:Plain");
    expect(matchingLayoutPreset(widgets, { runway: 6 }, [wide, plain])).toBe("custom");
  });
});

describe("a saved arrangement that could not be read is not written over (VS-113)", () => {
  const SAVED = ["runway", "needs_a_look"];

  /** Like `uiState`, but reading `broken` throws. */
  function failingRead(broken: string, initial: Record<string, unknown>) {
    const state = uiState(initial);
    const working = vi.mocked(invoke).getMockImplementation()!;
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "get_profile_ui_state" && (args as { key: string }).key === broken) throw new Error("read failed");
      return working(cmd, args);
    });
    return state;
  }

  it.each([
    ["dashboard_layout", { dashboard_layout: SAVED }],
    ["dashboard_card_settings", { dashboard_layout: SAVED }],
    // Needed to tell an untouched old default from a layout the person named.
    ["dashboard_custom_layouts", { dashboard_layout: OLD_DEFAULT_LAYOUT_V3 }],
  ])("writes neither the layout nor the card settings after reading %s threw", async (broken, initial) => {
    const { writes } = failingRead(broken, initial);
    const dashboard = openDashboard();
    // An edit made before the read has finished waits for it too.
    const early = saveDashboard(["debt_payoff"], {}, dashboard.owner);
    expect((await dashboard.loaded).readFailed).toBe(true);
    await early;
    await saveDashboard(["runway"], { runway: 6 }, dashboard.owner);
    expect(writes).toEqual([]);
  });

  it.each([
    ["missing", {}],
    ["not usable", { dashboard_layout: "not json", dashboard_card_settings: "not json" }],
  ])("saves as usual when the keys are %s", async (_case, initial) => {
    const { writes } = uiState(initial);
    const dashboard = openDashboard();
    expect((await dashboard.loaded).readFailed).toBeUndefined();
    await saveDashboard(["runway"], {}, dashboard.owner);
    expect(writes).toEqual(["dashboard_layout", "dashboard_card_settings"]);
  });

  it("saves under the profile generation read before the arrangement was", async () => {
    let generation = 3;
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? generation : null));
    const dashboard = openDashboard();
    await dashboard.loaded;
    generation = 4; // the profile changed
    await saveDashboard(["runway"], {}, dashboard.owner);
    const calls = vi.mocked(invoke).mock.calls;
    expect(calls[0][0]).toBe("get_current_generation");
    expect(calls.filter(([cmd]) => cmd === "get_current_generation")).toHaveLength(1);
    expect(calls.filter(([cmd]) => cmd === "set_profile_ui_state").map(([, args]) => (args as { expectedGeneration: number }).expectedGeneration)).toEqual([3, 3]);
  });

  it("does not save the named layouts on a category rename when they could not be read", async () => {
    const { writes } = failingRead("dashboard_custom_layouts", {});
    await renameCategoryWatchInPresets("Coffee", "Cafes", Promise.resolve(1));
    expect(writes).toEqual([]);
  });
});

describe("a first save that stopped half way (VS-113)", () => {
  const todoAnd = (id: string) => ({ dashboard_layout: ["needs_a_look", id] });

  it.each(["net_worth_trend", "spending_this_month", "month_budget", "upcoming_bills"])(
    "does not bring Insights back when the list already holds %s",
    async (id) => {
      uiState(todoAnd(id));
      expect(await loadDashboardLayout()).toEqual(["needs_a_look", id]);
    },
  );

  it("leaves a list that already holds Insights as it is", async () => {
    uiState({ dashboard_layout: ["needs_a_look", "runway", "insights"] });
    expect(await loadDashboardLayout()).toEqual(["needs_a_look", "runway", "insights"]);
  });

  it("still counts a list with a combined card as before version 2, even beside a new id", async () => {
    uiState({ dashboard_layout: ["needs_a_look", "net_worth_trend", "budget_bills"] });
    expect(await loadDashboardLayout()).toEqual(["needs_a_look", "insights", "net_worth_trend", "month_budget", "upcoming_bills"]);
  });
});

describe("Reports cards and the per-card detail setting (VS-118)", () => {
  const NEW_IDS = [
    "income_summary", "income_flow", "categories_by_month", "daily_spending", "spending_by_member", "spending_by_tag",
    "savings_rate_trend", "year_by_year", "comparison_income", "comparison_spending", "comparison_savings",
    "comparison_investments", "comparison_debt",
  ] as WidgetId[];

  it("lists the 13 Reports cards in the catalog, from the Reports page, and relabels Net worth by person", () => {
    for (const id of NEW_IDS) {
      const entry = WIDGET_CATALOG.find((w) => w.id === id);
      expect([id, entry?.group, entry?.source]).toEqual([id, "report", "Reports"]);
    }
    const label = (id: string) => WIDGET_CATALOG.find((w) => w.id === id)?.label;
    expect(label("income_summary")).toBe("Income, spending and savings rate");
    expect(label("income_flow")).toBe("Where income went");
    expect(label("categories_by_month")).toBe("Categories by month");
    expect(label("daily_spending")).toBe("Daily spending");
    expect(label("spending_by_member")).toBe("Spending by person, over a period");
    expect(label("spending_by_tag")).toBe("Spending by tag");
    expect(label("savings_rate_trend")).toBe("Savings rate");
    expect(label("year_by_year")).toBe("Year by year");
    expect(label("comparison_income")).toBe("Compare your income");
    expect(label("comparison_spending")).toBe("Compare your spending");
    expect(label("comparison_savings")).toBe("Compare your savings");
    expect(label("comparison_investments")).toBe("Compare your investments");
    expect(label("comparison_debt")).toBe("Compare your debt");
    expect(label("net_worth_by_member")).toBe("Net worth by person");
  });

  it("keeps the new cards through a save and load", async () => {
    uiState();
    await saveDashboardLayout(["stat_cash", ...NEW_IDS]);
    expect(await loadDashboardLayout()).toEqual(["stat_cash", ...NEW_IDS]);
  });

  it("gives the new cards their widths", () => {
    const wide = [6, 8, 12], standard = [4, 6, 8, 12];
    const table: [WidgetId, number, number[]][] = [
      ["income_summary", 4, standard],
      ["income_flow", 8, wide],
      ["categories_by_month", 8, wide],
      ["daily_spending", 8, wide],
      ["spending_by_member", 4, standard],
      ["spending_by_tag", 4, standard],
      ["year_by_year", 8, wide],
      ["savings_rate_trend", 6, standard],
      ["comparison_income", 4, standard],
      ["comparison_spending", 4, standard],
      ["comparison_savings", 4, standard],
      ["comparison_investments", 4, standard],
      ["comparison_debt", 4, standard],
      ["net_worth_by_member", 6, standard],
    ];
    for (const [id, initial, allowed] of table) expect([id, cardWidthRules(id)]).toEqual([id, { initial, allowed }]);
  });

  it("saves a card's detail beside its width and loads it back", async () => {
    const state = uiState();
    await saveDashboard(["daily_spending"], {}, Promise.resolve(1), { daily_spending: "full" });
    expect(JSON.parse(state.values.get("dashboard_card_settings")!)).toEqual({ version: 2, cards: { daily_spending: { detail: "full" } } });
    expect(await loadDashboard()).toEqual({ widgets: ["daily_spending"], widths: {}, details: { daily_spending: "full" } });
    await saveDashboard(["daily_spending"], { daily_spending: 12 }, Promise.resolve(1), { daily_spending: "full" });
    expect(JSON.parse(state.values.get("dashboard_card_settings")!).cards).toEqual({ daily_spending: { width: 12, detail: "full" } });
  });

  it("does not write a card at its default width and detail, or a detail for a card not in the layout", async () => {
    const state = uiState();
    await saveDashboard(["daily_spending", "runway"], { daily_spending: 8 }, Promise.resolve(1), { daily_spending: "summary", year_by_year: "full" });
    expect(JSON.parse(state.values.get("dashboard_card_settings")!)).toEqual({ version: 2, cards: {} });
  });

  it("still loads a card with only a width, and reads an unknown detail as summary", async () => {
    uiState({
      dashboard_layout: ["runway", "daily_spending", "year_by_year"],
      dashboard_card_settings: { version: 2, cards: { runway: { width: 6 }, daily_spending: { detail: "bogus" }, year_by_year: { detail: "full" } } },
    });
    expect(await loadDashboard()).toEqual({ widgets: ["runway", "daily_spending", "year_by_year"], widths: { runway: 6 }, details: { year_by_year: "full" } });
  });

  it("reads detail as summary for a card that has no detail setting", () => {
    expect(CARDS_WITH_DETAIL.has("daily_spending")).toBe(true);
    expect(CARDS_WITH_DETAIL.has("spending_by_tag")).toBe(true);
    expect(CARDS_WITH_DETAIL.has("net_worth_by_member")).toBe(false);
    expect(CARDS_WITH_DETAIL.has("spending_by_member")).toBe(false);
    expect(CARDS_WITH_DETAIL.has("runway")).toBe(false);
    expect(cardDetail("daily_spending", { daily_spending: "full" })).toBe("full");
    expect(cardDetail("daily_spending", {})).toBe("summary");
    expect(cardDetail("runway", { runway: "full" })).toBe("summary");
  });

  it("keeps a saved layout's details through readCustomLayoutPresets, for cards in it, as full only", async () => {
    const details = { daily_spending: "full", year_by_year: "full", income_flow: "bogus" } as unknown as CardDetails;
    uiState({ dashboard_custom_layouts: [{ name: "Mine", version: 2, widgets: ["daily_spending", "runway"], details }] });
    expect(await loadCustomLayoutPresets()).toEqual([{ name: "Mine", widgets: ["daily_spending", "runway"], details: { daily_spending: "full" } }]);
  });

  it("round-trips a saved layout with details", async () => {
    const mine = { name: "Mine", widgets: ["daily_spending"] as WidgetId[], details: { daily_spending: "full" } as CardDetails };
    uiState();
    await saveCustomLayoutPresets([mine], Promise.resolve(1));
    expect(await loadCustomLayoutPresets()).toEqual([mine]);
  });

  it("names a layout custom when only a card's detail differs from a saved layout", () => {
    const widgets: WidgetId[] = ["stat_cash", "daily_spending"];
    const saved = { name: "Mine", widgets, details: { daily_spending: "full" } as CardDetails };
    expect(matchingLayoutPreset(widgets, {}, [saved], { daily_spending: "full" })).toBe("custom:Mine");
    expect(matchingLayoutPreset(widgets, {}, [saved], {})).toBe("custom");
    expect(matchingLayoutPreset(widgets, {}, [{ name: "Plain", widgets }], { daily_spending: "full" })).toBe("custom");
    expect(matchingLayoutPreset(DEFAULT_LAYOUT, {}, [], {})).toBe("default");
  });
});

describe("Cash Flow cards (VS-119)", () => {
  const NEW_CARDS: [WidgetId, string][] = [
    ["six_months", "Six months at a glance"],
    ["cash_forecast", "Cash forecast"],
    ["income_vs_expenses", "Income vs. expenses"],
    ["cashflow_last_year", "This year vs. last year"],
    ["top_categories", "Top categories"],
  ];

  it("lists the new cards under Cash Flow with their names, and leaves the two existing ones", () => {
    for (const [id, label] of [...NEW_CARDS, ["top_merchants", "Top merchants"], ["debt_payoff", "Debt payoff planner"]]) {
      expect(WIDGET_CATALOG.find((w) => w.id === id)).toEqual({ id, label, group: "report", source: "Cash Flow" });
    }
  });

  it("keeps the new cards through a save and load", async () => {
    const layout: WidgetId[] = ["stat_cash", ...NEW_CARDS.map(([id]) => id)];
    uiState();
    await saveDashboardLayout(layout);
    expect(await loadDashboardLayout()).toEqual(layout);
  });

  it("gives the Cash Flow cards their widths, the existing two unchanged", () => {
    const wide = [6, 8, 12], standard = [4, 6, 8, 12];
    const table: [WidgetId, number, number[]][] = [
      ["six_months", 8, wide],
      ["cash_forecast", 8, wide],
      ["income_vs_expenses", 6, standard],
      ["cashflow_last_year", 6, standard],
      ["top_categories", 6, standard],
      ["top_merchants", 6, standard],
      ["debt_payoff", 6, wide],
    ];
    for (const [id, initial, allowed] of table) expect([id, cardWidthRules(id)]).toEqual([id, { initial, allowed }]);
  });

  it("gives only Debt payoff a Full detail setting", () => {
    expect(cardDetail("debt_payoff", { debt_payoff: "full" })).toBe("full");
    for (const [id] of [...NEW_CARDS, ["top_merchants"]]) expect(CARDS_WITH_DETAIL.has(id as never)).toBe(false);
  });
});

describe("Investments cards (VS-120)", () => {
  const NEW_CARDS = [
    ["portfolio_summary", "Portfolio summary"],
    ["portfolio_history", "Portfolio value over time"],
    ["holdings", "Holdings"],
    ["target_allocation", "Target allocation"],
    ["goal_projection", "Goal projection"],
    ["money_put_in", "Accumulation & projection"],
  ] as [WidgetId, string][];

  it("lists the six new cards under Investments with their names, beside Allocation", () => {
    for (const [id, label] of [...NEW_CARDS, ["allocation", "Allocation"]]) {
      expect(WIDGET_CATALOG.find((w) => w.id === id)).toEqual({ id, label, group: "report", source: "Investments" });
    }
  });

  it("keeps the new cards through a save and load", async () => {
    const layout: WidgetId[] = ["stat_cash", ...NEW_CARDS.map(([id]) => id)];
    uiState();
    await saveDashboardLayout(layout);
    expect(await loadDashboardLayout()).toEqual(layout);
  });

  it("gives the Investments cards their widths, Allocation unchanged", () => {
    const wide = [6, 8, 12], standard = [4, 6, 8, 12];
    const table: [WidgetId, number, number[]][] = [
      ["portfolio_summary", 6, standard],
      ["portfolio_history", 6, standard],
      ["holdings", 8, wide],
      ["allocation", 6, standard],
      ["target_allocation", 6, standard],
      ["goal_projection", 6, standard],
      ["money_put_in", 8, wide],
    ];
    for (const [id, initial, allowed] of table) expect([id, cardWidthRules(id)]).toEqual([id, { initial, allowed }]);
  });

  it("gives only Accumulation & projection a Full detail setting", () => {
    expect(cardDetail("money_put_in", { money_put_in: "full" })).toBe("full");
    for (const [id] of [...NEW_CARDS.slice(0, 5), ["allocation"]]) expect([id, CARDS_WITH_DETAIL.has(id as never)]).toEqual([id, false]);
  });
});

describe("Remaining report cards (VS-121)", () => {
  const NEW_CARDS = [
    ["budget_plan", "Spending against the plan", "Budget"],
    ["recurring_totals", "Bills and income totals", "Recurring"],
    ["bill_calendar", "Bill calendar", "Recurring"],
    ["bill_audit", "Bill costs", "Recurring"],
    ["own_and_owe", "What you own and owe", "Accounts"],
    ["property_valuables", "Property and valuables", "Accounts"],
    ["household_spending", "Spending by person, this month", "Household"],
    ["household_budget", "Budget by person", "Household"],
  ] as [WidgetId, string, string][];

  it("lists the eight new cards under the page their report is on", () => {
    for (const [id, label, source] of NEW_CARDS) {
      expect(WIDGET_CATALOG.find((w) => w.id === id)).toEqual({ id, label, group: "report", source });
    }
  });

  it("keeps the new cards through a save and load", async () => {
    const layout: WidgetId[] = ["stat_cash", ...NEW_CARDS.map(([id]) => id)];
    uiState();
    await saveDashboardLayout(layout);
    expect(await loadDashboardLayout()).toEqual(layout);
  });

  it("makes the calendar and the budget by person wide, the others standard", () => {
    const wide = { initial: 8, allowed: [6, 8, 12] }, standard = { initial: 6, allowed: [4, 6, 8, 12] };
    for (const [id] of NEW_CARDS) {
      expect([id, cardWidthRules(id)]).toEqual([id, id === "bill_calendar" || id === "household_budget" ? wide : standard]);
    }
  });

  it("gives a Full detail setting to the cards that have more to show", () => {
    const detailed: WidgetId[] = ["budget_plan", "bill_audit", "property_valuables", "upcoming_bills", "goals_overview", "recent_transactions"];
    for (const id of detailed) expect([id, cardDetail(id, { [id]: "full" } as CardDetails)]).toEqual([id, "full"]);
    for (const id of ["recurring_totals", "bill_calendar", "own_and_owe", "household_spending", "household_budget", "month_budget"] as WidgetId[]) {
      expect([id, cardDetail(id, { [id]: "full" } as CardDetails)]).toEqual([id, "summary"]);
    }
  });
});
