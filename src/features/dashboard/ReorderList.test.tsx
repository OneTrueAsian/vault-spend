// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ReorderList } from "./ReorderList";
import { widgetLabel, type WidgetId } from "../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ORDER: WidgetId[] = ["stat_net_worth", "stat_cash", "runway", "net_worth_trend"];
const hiddenSafe = (id: WidgetId) => id === "safe_to_spend";
const none = () => false;

let container: HTMLDivElement;
let root: Root;
const commits: { next: WidgetId[]; id: WidgetId }[] = [];
const removed: WidgetId[] = [];

// Holds the order the way the Dashboard does, so a move really re-orders the rows.
function Harness({ start, isHidden = none }: { start: WidgetId[]; isHidden?: (id: WidgetId) => boolean }) {
  const [order, setOrder] = useState(start);
  return (
    <ReorderList
      order={order}
      isHidden={isHidden}
      labelOf={widgetLabel}
      onCommit={(next, id) => {
        commits.push({ next, id });
        setOrder(next);
      }}
      onRemove={(id) => {
        removed.push(id);
        setOrder((o) => o.filter((w) => w !== id));
      }}
    />
  );
}

async function show(start: WidgetId[], isHidden?: (id: WidgetId) => boolean) {
  await act(async () => root.render(<Harness start={start} isHidden={isHidden} />));
}
const rows = () => [...container.querySelectorAll<HTMLElement>("[data-reorder-id]")];
const titles = () => rows().map((r) => r.querySelector(".dashboard-reorder-title")!.textContent);
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.getAttribute("aria-label") === name)!;
const click = (el: HTMLElement) => act(() => el.click());

beforeEach(() => {
  commits.length = 0;
  removed.length = 0;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

describe("ReorderList (narrow-window reorder, VS-151)", () => {
  it("shows one row per visible card with its title only, no figures", async () => {
    await show(ORDER);
    expect(titles()).toEqual(ORDER.map(widgetLabel));
    expect(container.textContent).not.toMatch(/[$0-9]/);
  });

  it("gives every button a name that includes the card's title", async () => {
    await show(ORDER);
    const runway = widgetLabel("runway");
    expect(button(`Move ${runway} up`)).toBeTruthy();
    expect(button(`Move ${runway} down`)).toBeTruthy();
    expect(button(`Move ${runway} to top`)).toBeTruthy();
    expect(container.querySelector(`[data-reorder-id="runway"] [data-value=""]`)!.getAttribute("aria-label")).toContain(runway);
  });

  it("disables Up on the first row and Down on the last", async () => {
    await show(ORDER);
    expect(button(`Move ${widgetLabel("stat_net_worth")} up`).disabled).toBe(true);
    expect(button(`Move ${widgetLabel("stat_net_worth")} to top`).disabled).toBe(true);
    expect(button(`Move ${widgetLabel("net_worth_trend")} down`).disabled).toBe(true);
    expect(button(`Move ${widgetLabel("stat_cash")} up`).disabled).toBe(false);
    expect(button(`Move ${widgetLabel("stat_cash")} down`).disabled).toBe(false);
  });

  it("Up and Down each commit once with the swapped order and the moved id", async () => {
    await show(ORDER);
    click(button(`Move ${widgetLabel("runway")} up`));
    expect(commits).toEqual([{ next: ["stat_net_worth", "runway", "stat_cash", "net_worth_trend"], id: "runway" }]);
    click(button(`Move ${widgetLabel("runway")} down`));
    expect(commits).toHaveLength(2);
    expect(commits[1]).toEqual({ next: ORDER, id: "runway" });
  });

  it("To top moves the card to the front and commits once", async () => {
    await show(ORDER);
    click(button(`Move ${widgetLabel("net_worth_trend")} to top`));
    expect(commits).toEqual([{ next: ["net_worth_trend", "stat_net_worth", "stat_cash", "runway"], id: "net_worth_trend" }]);
    expect(titles()[0]).toBe(widgetLabel("net_worth_trend"));
  });

  async function openMoveBefore(id: WidgetId) {
    const trigger = container.querySelector<HTMLButtonElement>(`[data-reorder-id="${id}"] .menu-select-toggle`)!;
    await act(async () => trigger.click());
    return [...document.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")];
  }

  it("Move before... lists every other visible title and commits the chosen position", async () => {
    await show(ORDER);
    const options = await openMoveBefore("net_worth_trend");
    expect(options.map((o) => o.textContent?.replace("✓", "").trim())).toEqual(
      ["stat_net_worth", "stat_cash", "runway"].map((id) => widgetLabel(id as WidgetId)),
    );
    await act(async () => options[1].click());
    expect(commits).toEqual([{ next: ["stat_net_worth", "net_worth_trend", "stat_cash", "runway"], id: "net_worth_trend" }]);
  });

  it("never lists or counts a hidden Safe to spend, and steps over it", async () => {
    const order: WidgetId[] = ["safe_to_spend", "stat_net_worth", "runway"];
    await show(order, hiddenSafe);
    expect(titles()).toEqual([widgetLabel("stat_net_worth"), widgetLabel("runway")]);
    expect(container.textContent).not.toContain(widgetLabel("safe_to_spend"));
    expect(button(`Move ${widgetLabel("stat_net_worth")} up`).disabled).toBe(true);
    const options = await openMoveBefore("runway");
    expect(options.map((o) => o.textContent?.replace("✓", "").trim())).toEqual([widgetLabel("stat_net_worth")]);
    await act(async () => options[0].click());
    expect(commits[0].next).toEqual(["safe_to_spend", "runway", "stat_net_worth"]);
  });

  it("after a move, focus is on the same card's same control", async () => {
    await show(ORDER);
    const down = button(`Move ${widgetLabel("stat_net_worth")} down`);
    down.focus();
    click(down);
    expect(titles()[1]).toBe(widgetLabel("stat_net_worth"));
    expect(document.activeElement).toBe(button(`Move ${widgetLabel("stat_net_worth")} down`));
    const up = button(`Move ${widgetLabel("net_worth_trend")} up`);
    up.focus();
    click(up);
    expect(document.activeElement).toBe(button(`Move ${widgetLabel("net_worth_trend")} up`));
  });

  it("when the used control has nothing left to do, focus stays in the same card on its next control", async () => {
    await show(ORDER);
    const top = button(`Move ${widgetLabel("runway")} to top`);
    top.focus();
    click(top);
    expect(titles()[0]).toBe(widgetLabel("runway"));
    expect(document.activeElement).toBe(button(`Move ${widgetLabel("runway")} down`));
  });

  it("Move before... onto the card right after the moved one changes nothing and commits nothing (D-020)", async () => {
    await show(ORDER);
    const options = await openMoveBefore("stat_net_worth");
    // Options are the other cards in order: stat_cash is the one right after stat_net_worth.
    await act(async () => options[0].click());
    expect(commits).toEqual([]);
    expect(titles()).toEqual(ORDER.map(widgetLabel));
  });

  it("Move before... onto the next visible card past a hidden one changes nothing and commits nothing (D-020)", async () => {
    const order: WidgetId[] = ["stat_net_worth", "safe_to_spend", "runway"];
    await show(order, hiddenSafe);
    const options = await openMoveBefore("stat_net_worth");
    await act(async () => options[0].click());
    expect(commits).toEqual([]);
    expect(titles()).toEqual([widgetLabel("stat_net_worth"), widgetLabel("runway")]);
  });

  it("after Move before..., focus is back on that card's menu button", async () => {
    await show(ORDER);
    const options = await openMoveBefore("net_worth_trend");
    await act(async () => options[0].click());
    expect(document.activeElement).toBe(container.querySelector(`[data-reorder-id="net_worth_trend"] .menu-select-toggle`));
  });

  it("every row has a Remove button named with its title, in the row's actions, that removes just that card (DASH-1)", async () => {
    await show(ORDER);
    const remove = button(`Remove ${widgetLabel("runway")}`);
    expect(remove.closest("[data-reorder-id]")!.getAttribute("data-reorder-id")).toBe("runway");
    expect(remove.closest(".dashboard-reorder-actions")).not.toBeNull();
    click(remove);
    expect(removed).toEqual(["runway"]);
    expect(commits).toEqual([]);
    expect(titles()).toEqual(["stat_net_worth", "stat_cash", "net_worth_trend"].map((id) => widgetLabel(id as WidgetId)));
  });

  it("after Remove, focus goes to the next row's Remove button, or the one before when the last row went (DASH-1)", async () => {
    await show(ORDER);
    const cash = button(`Remove ${widgetLabel("stat_cash")}`);
    cash.focus();
    click(cash);
    expect(document.activeElement).toBe(button(`Remove ${widgetLabel("runway")}`));
    const last = button(`Remove ${widgetLabel("net_worth_trend")}`);
    last.focus();
    click(last);
    expect(document.activeElement).toBe(button(`Remove ${widgetLabel("runway")}`));
  });

  it("removing the last remaining card moves focus to the empty list (DASH-1)", async () => {
    await show(["runway"]);
    const only = button(`Remove ${widgetLabel("runway")}`);
    only.focus();
    click(only);
    expect(rows()).toHaveLength(0);
    expect(document.activeElement).toBe(container.querySelector(".dashboard-reorder-list"));
  });

  it("never offers Remove for a hidden Safe to spend (DASH-1)", async () => {
    await show(["safe_to_spend", "runway"], hiddenSafe);
    expect(container.querySelector(`[aria-label="Remove ${widgetLabel("safe_to_spend")}"]`)).toBeNull();
  });
});
