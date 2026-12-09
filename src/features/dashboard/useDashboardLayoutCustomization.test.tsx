// @vitest-environment jsdom
//
// VS-113: the saved layouts of the person's own are not written over after a failed read, or into another profile.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
import { invoke } from "@tauri-apps/api/core";
import { useDashboardLayoutCustomization } from "./useDashboardLayoutCustomization";
import type { CardDetails, WidgetId } from "../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement, root: Root;
let layouts: ReturnType<typeof useDashboardLayoutCustomization>;
let generation: number;
let broken: boolean;

let widgetsInUse: WidgetId[] = ["runway"];
let detailsInUse: CardDetails = {};
function Probe() {
  layouts = useDashboardLayoutCustomization(widgetsInUse, {}, detailsInUse);
  return null;
}
const writes = () =>
  vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "set_profile_ui_state").map(([, args]) => args as { key: string; value?: string; expectedGeneration: number });
async function saveAs(name: string) {
  act(() => layouts.setNewLayoutName(name));
  await act(async () => layouts.saveCurrentLayout());
}

beforeEach(() => {
  generation = 3;
  broken = false;
  widgetsInUse = ["runway"];
  detailsInUse = {};
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "get_current_generation") return generation;
    if (cmd === "is_ui_state_migrated") return true;
    if (cmd === "get_profile_ui_state" && broken && (args as { key: string }).key === "dashboard_custom_layouts") throw new Error("read failed");
    return null;
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

describe("saving the person's own layouts", () => {
  it("saves the card details with the layout, and leaves them out when there are none (VS-118)", async () => {
    detailsInUse = { daily_spending: "full", stat_cash: "full" };
    widgetsInUse = ["daily_spending", "stat_cash"];
    await act(async () => root.render(<Probe />));
    await saveAs("Deep");
    // Only a card that has a detail setting keeps one.
    expect(JSON.parse(writes().at(-1)!.value!)).toEqual([{ name: "Deep", widgets: ["daily_spending", "stat_cash"], widths: {}, details: { daily_spending: "full" }, version: 2 }]);
    detailsInUse = {};
    await act(async () => root.render(<Probe />));
    await saveAs("Plain");
    expect(JSON.parse(writes().at(-1)!.value!).find((p: { name: string }) => p.name === "Plain")).not.toHaveProperty("details");
  });

  it("writes nothing, on save or delete, after the saved layouts could not be read", async () => {
    broken = true;
    await act(async () => root.render(<Probe />));
    await saveAs("Mine");
    await act(async () => layouts.deleteCustomLayout("Mine"));
    expect(writes()).toEqual([]);
  });

  it("saves under the profile generation read when the layouts were loaded", async () => {
    await act(async () => root.render(<Probe />));
    generation = 4;
    await saveAs("Mine");
    await act(async () => layouts.deleteCustomLayout("Mine"));
    expect(writes().map((w) => [w.key, w.expectedGeneration])).toEqual([
      ["dashboard_custom_layouts", 3],
      ["dashboard_custom_layouts", 3],
    ]);
  });
});
