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
  investmentWidgetId,
  loadCustomLayoutPresets,
  loadDashboardLayout,
  matchingLayoutPreset,
  parseWidgetId,
  renameCategoryWatch,
  renameCategoryWatchInPresets,
  saveCustomLayoutPresets,
  saveDashboardLayout,
  watchWidgetId,
  type WidgetId,
} from "./dashboardLayout";

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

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
      "runway",
      "trend_spending",
      "budget_bills",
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

    expect(await loadDashboardLayout()).toEqual(OLD_DEFAULT_LAYOUT_V1);
  });

  it("an order that only differs by one widget from the old default is a custom order, kept as saved", async () => {
    const almost = OLD_DEFAULT_LAYOUT_V1.filter((id) => id !== "recent_transactions");
    vi.mocked(invoke).mockResolvedValue(JSON.stringify(almost));

    expect(await loadDashboardLayout()).toEqual(almost);
  });

  it("still names the new order 'default' in the Layout menu", () => {
    expect(matchingLayoutPreset(DEFAULT_LAYOUT)).toBe("default");
    expect(matchingLayoutPreset([...OLD_DEFAULT_LAYOUT_V1])).toBe("custom");
  });
});

describe("the Savings goals card (VS-31 F6)", () => {
  const savedLayout = (layout: readonly WidgetId[], named: { name: string; widgets: readonly WidgetId[] }[] = []) =>
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd !== "get_profile_ui_state") return null;
      const key = (args as { key: string }).key;
      if (key === "dashboard_layout") return JSON.stringify(layout);
      if (key === "dashboard_custom_layouts") return JSON.stringify(named);
      return null;
    });

  it("is a core widget named Savings goals, so it can be added from Add widget", () => {
    expect(WIDGET_CATALOG.find((w) => w.id === "goals_overview")).toEqual({ id: "goals_overview", label: "Savings goals", group: "core" });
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
    expect(await loadDashboardLayout()).toEqual(OLD_DEFAULT_LAYOUT_V2);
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
    expect(matchingLayoutPreset([...OLD_DEFAULT_LAYOUT_V2])).toBe("custom");
  });
});

describe("Safe to spend moves to the top of the default (VS-149)", () => {
  const savedLayout = (layout: readonly WidgetId[], named: { name: string; widgets: readonly WidgetId[] }[] = []) =>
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
    expect(await loadDashboardLayout()).toEqual(OLD_DEFAULT_LAYOUT_V3);
  });

  it("names a layout that is exactly the previous order a custom layout in the Layout menu", () => {
    expect(matchingLayoutPreset([...OLD_DEFAULT_LAYOUT_V3])).toBe("custom");
  });

  it("does not move Safe to spend for someone who arranged their own Dashboard", async () => {
    const mine: WidgetId[] = ["stat_net_worth", "safe_to_spend", "recent_transactions"];
    savedLayout(mine);
    expect(await loadDashboardLayout()).toEqual(mine);
  });
});

describe("loadDashboardLayout", () => {
  it("returns the default layout when nothing is saved", async () => {
    vi.mocked(invoke).mockResolvedValue(null);

    expect(await loadDashboardLayout()).toEqual(DEFAULT_LAYOUT);
    expect(invoke).toHaveBeenCalledWith("get_profile_ui_state", { key: "dashboard_layout" });
  });

  it("expands a legacy combined 'stats' entry into the 4 new ids, in place", async () => {
    vi.mocked(invoke).mockResolvedValue(JSON.stringify(["needs_a_look", "stats", "runway"]));

    expect(await loadDashboardLayout()).toEqual([
      "needs_a_look",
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

  it("saves through set_profile_ui_state with the current generation", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === "get_current_generation" ? 7 : undefined));

    await saveDashboardLayout(["stat_debt", "stat_cash", "recent_transactions"]);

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
    let stored: string | null = null;
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "get_current_generation") return 1;
      if (cmd === "set_profile_ui_state") {
        stored = (args as { value: string }).value;
        return undefined;
      }
      if (cmd === "get_profile_ui_state") return stored;
      return undefined;
    });

    await saveDashboardLayout(["stat_cash", accountWidgetId(7), bucketWidgetId(3), investmentWidgetId("Brokerage")]);

    expect(await loadDashboardLayout()).toEqual(["stat_cash", "account:7", "bucket:3", "investment:Brokerage"]);
  });

  it("keeps watch tiles (VS-46) through a save and load, and drops a malformed one", async () => {
    let stored: string | null = null;
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "get_current_generation") return 1;
      if (cmd === "set_profile_ui_state") {
        stored = (args as { value: string }).value;
        return undefined;
      }
      if (cmd === "get_profile_ui_state") return stored;
      return undefined;
    });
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

    await renameCategoryWatchInPresets("Coffee", "Cafes");
    expect(await loadCustomLayoutPresets()).toEqual([
      { name: "Mine", widgets: ["stat_cash", "watch:category:Cafes"] },
      { name: "Other", widgets: ["stat_cash"] },
    ]);
    await renameCategoryWatchInPresets("Tea", "Herbal tea");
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
    expect(matchingLayoutPreset(DEFAULT_LAYOUT)).toBe("default");
  });

  it("reports 'custom' once the arrangement diverges from every preset", () => {
    expect(matchingLayoutPreset(["stat_net_worth", "runway"])).toBe("custom");
  });

  it("matches a saved custom preset, returned as custom:<name>", () => {
    const widgets: WidgetId[] = ["stat_net_worth", "runway"];
    expect(matchingLayoutPreset(widgets, [{ name: "My Report", widgets }])).toBe("custom:My Report");
  });

  it("still reports 'custom' when the arrangement matches no saved preset by name", () => {
    const widgets: WidgetId[] = ["stat_net_worth", "runway"];
    expect(matchingLayoutPreset(widgets, [{ name: "Other", widgets: ["stat_cash"] }])).toBe("custom");
  });
});

describe("loadCustomLayoutPresets / saveCustomLayoutPresets", () => {
  it("returns an empty list when nothing is saved", async () => {
    vi.mocked(invoke).mockResolvedValue(null);

    expect(await loadCustomLayoutPresets()).toEqual([]);
    expect(invoke).toHaveBeenCalledWith("get_profile_ui_state", { key: "dashboard_custom_layouts" });
  });

  it("round-trips a saved custom preset", async () => {
    let stored: string | null = null;
    vi.mocked(invoke).mockImplementation(async (cmd, args) => {
      if (cmd === "get_current_generation") return 1;
      if (cmd === "set_profile_ui_state") {
        stored = (args as { value: string }).value;
        return undefined;
      }
      if (cmd === "get_profile_ui_state") return stored;
      return undefined;
    });
    const presets = [{ name: "Weekly check-in", widgets: ["stat_net_worth", "runway"] as WidgetId[] }];

    await saveCustomLayoutPresets(presets);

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

    await saveCustomLayoutPresets([{ name: "Weekly", widgets: ["runway"] }]);

    expect(localStorage.getItem("meadow-dashboard-custom-layouts")).toBeNull();
  });
});
