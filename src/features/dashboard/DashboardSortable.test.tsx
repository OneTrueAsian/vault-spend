// @vitest-environment jsdom
//
// Grip-only sortable cards for the dashboard (VS-151). jsdom has no layout and no real pointer capture, so the
// pointer, touch and keyboard sensors cannot be driven here. What IS driven is the real library: a drag is started,
// hovered, dropped and stopped through the real drag manager (manager.actions.start / setDropTarget / stop), which
// fires the same dragstart / dragover / dragend events the sensors would. That proves what the page and React's
// tree do on every hover (they never disagree), the live order, the single commit, cancel and outside-drop, and the
// cancel guard against the real drag status. It does NOT prove: the grip as the only starter (sensor activation),
// mouse / touch / keyboard gestures, the collision geometry (jsdom rectangles are all zero), the drag overlay's look,
// autoscroll, or screen-reader speech. Those are Task 6 on the real app.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect, useState, type ReactNode, type RefObject } from "react";
import { useDragDropManager } from "@dnd-kit/react";
import { createRoot, type Root } from "react-dom/client";
import { SortableKeyboardPlugin } from "@dnd-kit/dom/sortable";
import { DashboardSortable, SortableCard, closestCenter, dragClasses, pointInRect, shouldCancelDrag } from "./DashboardSortable";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { installDragStubs, stubCardRects } from "../../testSupport/dragJsdomStubs";

// Lets a test read what useSortable was given. It still runs the real hook.
const sortableInputs = vi.hoisted(() => [] as { plugins?: unknown[] }[]);
vi.mock("@dnd-kit/react/sortable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/react/sortable")>();
  return {
    ...actual,
    useSortable: ((input: { plugins?: unknown[] }) => {
      sortableInputs.push(input);
      return actual.useSortable(input as never);
    }) as typeof actual.useSortable,
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

installDragStubs();

const ids = (...v: string[]) => v as WidgetId[];
const hidden = (id: WidgetId) => id === ("safe_to_spend" as WidgetId);
const labels: Record<string, string> = { income: "Income", runway: "Runway", safe_to_spend: "Safe to spend", spending: "Spending" };
const labelOf = (id: WidgetId) => labels[id] ?? id;
const noList = { current: null } as RefObject<HTMLElement | null>;
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });

describe("DashboardSortable", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  async function show(opts: { disabled?: boolean; onCommit?: () => void } = {}) {
    const order = ids("income", "safe_to_spend", "runway", "spending");
    const cards = (drawn: WidgetId[]): ReactNode =>
      drawn.map((id) => (
        <SortableCard key={id} id={id}>
          {({ gripProps }) => (
            <section data-widget-id={id}>
              <button type="button" data-grip={id} {...gripProps}>
                grip
              </button>
            </section>
          )}
        </SortableCard>
      ));
    await act(async () => {
      root.render(
        <DashboardSortable
          order={order}
          disabled={opts.disabled ?? false}
          isHidden={hidden}
          labelOf={labelOf}
          listRef={noList}
          onCommit={opts.onCommit ?? (() => {})}
        >
          {cards}
        </DashboardSortable>,
      );
    });
    // The library schedules its own DOM changes; give them time to appear (they must not).
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  }

  it("renders the cards in the order given", async () => {
    await show();
    const seen = [...container.querySelectorAll("[data-widget-id]")].map((el) => el.getAttribute("data-widget-id"));
    expect(seen).toEqual(["income", "safe_to_spend", "runway", "spending"]);
  });

  it("gives every visible card a grip that can be dragged, and a hidden card none", async () => {
    await show();
    const grip = (id: string) => container.querySelector(`[data-grip="${id}"]`) as HTMLElement;
    for (const id of ["income", "runway", "spending"]) {
      expect(grip(id).getAttribute("aria-roledescription")).toBeTruthy();
      expect(grip(id).getAttribute("aria-label")).toBe(`Reorder ${labelOf(id as WidgetId)}`);
      // A plain button, not a toggle (D-012).
      expect(grip(id).hasAttribute("aria-pressed")).toBe(false);
    }
    expect(grip("safe_to_spend").hasAttribute("aria-roledescription")).toBe(false);
    expect(grip("safe_to_spend").hasAttribute("aria-label")).toBe(false);
  });

  it("describes how to move a card with the keyboard, in words only, on every grip (DASH-6)", async () => {
    await show();
    const grip = (id: string) => container.querySelector(`[data-grip="${id}"]`) as HTMLElement;
    for (const id of ["income", "runway", "spending"]) {
      const hint = document.getElementById(grip(id).getAttribute("aria-describedby")!);
      expect(hint?.textContent).toBe("Press Space, then the arrow keys, then Space to drop. Press Escape to cancel.");
      expect(hint?.className).toContain("sr-only");
    }
    expect(grip("safe_to_spend").hasAttribute("aria-describedby")).toBe(false);
  });

  it("gives no grip any drag attributes when disabled", async () => {
    await show({ disabled: true });
    for (const el of container.querySelectorAll("[data-grip]")) {
      expect(el.hasAttribute("aria-roledescription")).toBe(false);
      expect(el.hasAttribute("aria-label")).toBe(false);
      expect(el.hasAttribute("aria-describedby")).toBe(false);
      expect(el.hasAttribute("aria-pressed")).toBe(false);
    }
  });

  it("does not commit on mount", async () => {
    const onCommit = vi.fn();
    await show({ onCommit });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("adds no library screen-reader text, live region or description to the page", async () => {
    await show();
    const text = document.body.textContent ?? "";
    expect(text).not.toMatch(/Draggable item|dropped over|Picked up|droppable target|draggable item/i);
    expect(document.body.querySelector("[role='status'], [aria-live]")).toBeNull();
    // The only description is the app's own keyboard hint (DASH-6), never the library's.
    for (const el of document.body.querySelectorAll("[aria-describedby]")) {
      expect(document.getElementById(el.getAttribute("aria-describedby")!)?.textContent).toMatch(/^Press Space, then the arrow keys/);
    }
    expect(document.body.querySelector("[id^='dnd-']")).toBeNull();
  });
});

// A card must keep its contents (state, DOM node) when Customize is switched on or off and when a card is
// hidden or shown. Only the library hook may change, never the element type around the card.
describe("SortableCard stays mounted", () => {
  let root: Root;
  let container: HTMLDivElement;
  let mounts: Record<string, number>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mounts = {};
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function Probe({ id }: { id: string }) {
    const [clicks, setClicks] = useState(0);
    useEffect(() => {
      mounts[id] = (mounts[id] ?? 0) + 1;
    }, [id]);
    return (
      <button type="button" data-probe={id} onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
    );
  }

  async function render(disabled: boolean, isHidden: (id: WidgetId) => boolean) {
    const order = ids("income", "safe_to_spend", "runway");
    await act(async () => {
      root.render(
        <DashboardSortable order={order} disabled={disabled} isHidden={isHidden} labelOf={labelOf} listRef={noList} onCommit={() => {}}>
          {(drawn) =>
            drawn.map((id) => (
              <SortableCard key={id} id={id}>
                {({ gripProps, cardRef }) => (
                  <section data-widget-id={id} ref={cardRef}>
                    <button type="button" data-grip={id} {...gripProps}>
                      grip
                    </button>
                    <Probe id={id} />
                  </section>
                )}
              </SortableCard>
            ))
          }
        </DashboardSortable>,
      );
    });
  }
  const probe = (id: string) => container.querySelector(`[data-probe="${id}"]`) as HTMLElement;
  const grip = (id: string) => container.querySelector(`[data-grip="${id}"]`) as HTMLElement;

  it("keeps the same nodes and state when Customize is switched on and off", async () => {
    await render(true, hidden);
    const before = probe("income");
    await act(async () => before.click());
    expect(before.textContent).toBe("1");
    await render(false, hidden);
    expect(probe("income")).toBe(before);
    expect(before.textContent).toBe("1");
    await render(true, hidden);
    expect(probe("income")).toBe(before);
    expect(before.textContent).toBe("1");
    expect(mounts.income).toBe(1);
  });

  it("keeps the same nodes and state when a card is hidden or shown", async () => {
    await render(false, () => false);
    const before = probe("runway");
    await act(async () => before.click());
    await render(false, (id) => id === ("runway" as WidgetId));
    expect(probe("runway")).toBe(before);
    expect(before.textContent).toBe("1");
    await render(false, () => false);
    expect(probe("runway")).toBe(before);
    expect(before.textContent).toBe("1");
    expect(mounts.runway).toBe(1);
  });

  it("puts drag listeners on a grip only while dragging is on and the card is visible", async () => {
    const bound: Element[] = [];
    const original = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (this: EventTarget, type: string, ...rest: [unknown, unknown?]) {
      if (type === "pointerdown" && this instanceof Element && this.hasAttribute("data-grip")) bound.push(this);
      return (original as (...a: unknown[]) => void).call(this, type, ...rest);
    } as typeof original;
    try {
      await render(false, hidden);
      expect(bound).toContain(grip("income"));
      expect(bound).not.toContain(grip("safe_to_spend"));
      bound.length = 0;
      await render(true, () => false);
      expect(grip("income").hasAttribute("aria-roledescription")).toBe(false);
      expect(bound).toEqual([]);
    } finally {
      EventTarget.prototype.addEventListener = original;
    }
  });
});

describe("pure helpers", () => {
  const rect = { left: 10, right: 110, top: 20, bottom: 220 };
  it("pointInRect counts the edges as inside and everything else as outside", () => {
    expect(pointInRect({ x: 10, y: 20 }, rect)).toBe(true);
    expect(pointInRect({ x: 110, y: 220 }, rect)).toBe(true);
    expect(pointInRect({ x: 60, y: 100 }, rect)).toBe(true);
    expect(pointInRect({ x: 9, y: 100 }, rect)).toBe(false);
    expect(pointInRect({ x: 60, y: 221 }, rect)).toBe(false);
  });

  it("dragClasses puts both the dimmed and the outlined class on the held card only (D-008 ruling)", () => {
    expect(dragClasses({ isDragging: true })).toBe(" dashboard-widget-dragging dashboard-drop-target");
    expect(dragClasses({ isDragging: false })).toBe("");
  });

  it("closestCenter picks the card whose centre is nearest the held card, and never returns null for a card with a shape", () => {
    const at = (id: string, x: number, y: number) => ({ id, shape: { center: { x, y }, containsPoint: () => false } });
    const op = { shape: { current: { center: { x: 100, y: 100 } } }, position: { current: { x: 0, y: 0 } } };
    const score = (d: ReturnType<typeof at>) => (closestCenter as unknown as (i: unknown) => { value: number } | null)({ dragOperation: op, droppable: d })!.value;
    expect(score(at("near", 110, 100))).toBeGreaterThan(score(at("far", 500, 500)));
    // Far outside everything is still a (small) collision, which is why dropping outside is decided by the pointer.
    expect(score(at("far", 5000, 5000))).toBeGreaterThan(0);
    expect((closestCenter as unknown as (i: unknown) => unknown)({ dragOperation: op, droppable: { id: "x", shape: null } })).toBeNull();
  });

  // D-014: the card the pointer is over wins, whatever card's centre is nearer the card-sized drag shape.
  it("closestCenter picks the card the pointer is inside, even when another card's centre is nearer the drag shape", () => {
    const pointer = { x: 500, y: 500 };
    const op = { shape: { current: { center: { x: 100, y: 100 } } }, position: { current: pointer } };
    const card = (id: string, cx: number, cy: number, rect: { left: number; right: number; top: number; bottom: number }) => ({
      id,
      shape: { center: { x: cx, y: cy }, containsPoint: (p: { x: number; y: number }) => pointInRect(p, rect) },
    });
    const under = card("under", 520, 560, { left: 450, right: 590, top: 440, bottom: 680 });
    const nearer = card("nearer", 110, 100, { left: 60, right: 160, top: 60, bottom: 140 });
    const run = (d: ReturnType<typeof card>) => (closestCenter as unknown as (i: unknown) => { priority: number; value: number } | null)({ dragOperation: op, droppable: d })!;
    const a = run(under);
    const b = run(nearer);
    // The collision list is ordered by priority first, then by value, highest first.
    const winner = a.priority !== b.priority ? (a.priority > b.priority ? "under" : "nearer") : a.value > b.value ? "under" : "nearer";
    expect(winner).toBe("under");
    // With the pointer inside neither card, the nearest centre still decides.
    const outsideOp = { ...op, position: { current: { x: 5000, y: 5000 } } };
    const runOutside = (d: ReturnType<typeof card>) => (closestCenter as unknown as (i: unknown) => { priority: number; value: number })({ dragOperation: outsideOp, droppable: d });
    expect(runOutside(nearer).priority).toBe(runOutside(under).priority);
    expect(runOutside(nearer).value).toBeGreaterThan(runOutside(under).value);
  });
});

// Real drag through the real manager, with cards under different parents (a stats row and solo cards), like the
// Dashboard. income and cash are compact and share a row; the rest are solo.
describe("live reorder (real library, programmatic drag)", () => {
  let root: Root;
  let container: HTMLDivElement;
  let manager: ReturnType<typeof useDragDropManager> = null;
  let listEl: { getBoundingClientRect: () => object };
  let listRef: RefObject<HTMLElement | null>;
  let mounts: Record<string, number>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mounts = {};
    stubCardRects(["income", "cash", "spending", "runway", "safe_to_spend"]);
    inside();
    listRef = { current: listEl as unknown as HTMLElement };
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  const inside = () => (listEl = { getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 100 }) });
  const outside = () => (listEl = { getBoundingClientRect: () => ({ left: 500, top: 500, right: 600, bottom: 600 }) });
  const COMPACT = new Set(["income", "cash"]);

  function Grab() {
    manager = useDragDropManager();
    return null;
  }
  function Probe({ id }: { id: string }) {
    const [clicks, setClicks] = useState(0);
    useEffect(() => {
      mounts[id] = (mounts[id] ?? 0) + 1;
    }, [id]);
    return (
      <button type="button" data-probe={id} onClick={() => setClicks((n) => n + 1)}>
        {clicks}
      </button>
    );
  }
  const card = (id: WidgetId) => (
    <SortableCard key={id} id={id}>
      {(api) => (
        <section ref={api.cardRef} data-widget-id={id} className={"card" + dragClasses(api)}>
          <Probe id={id} />
        </section>
      )}
    </SortableCard>
  );
  // Consecutive compact cards share one .stats row (keyed by its first card); every other card is solo and keyed by
  // its id, as in DashboardView.
  function rows(drawn: WidgetId[], isHidden: (id: WidgetId) => boolean): ReactNode[] {
    const out: ReactNode[] = [];
    let run: WidgetId[] = [];
    const flush = () => {
      if (run.length) out.push(<div key={run[0]} className="stats">{run.map(card)}</div>);
      run = [];
    };
    for (const id of drawn.filter((w) => !isHidden(w))) {
      if (COMPACT.has(id)) run.push(id);
      else {
        flush();
        out.push(card(id));
      }
    }
    flush();
    return out;
  }

  async function mount(order: WidgetId[], opts: { disabled?: boolean; onCommit?: (next: WidgetId[], id: WidgetId) => void; isHidden?: (id: WidgetId) => boolean; renderHidden?: boolean } = {}) {
    const isHidden = opts.isHidden ?? hidden;
    await act(async () => {
      root.render(
        <DashboardSortable order={order} disabled={opts.disabled ?? false} isHidden={isHidden} labelOf={labelOf} listRef={listRef} onCommit={opts.onCommit ?? (() => {})}>
          {(drawn) => (
            <>
              <Grab />
              <p role="status" data-announcer />
              {rows(drawn, opts.renderHidden ? () => false : isHidden)}
            </>
          )}
        </DashboardSortable>,
      );
    });
    await settle();
  }
  const seen = () => [...container.querySelectorAll("[data-widget-id]")].map((el) => el.getAttribute("data-widget-id"));
  // Each .stats row as the list of cards inside it.
  const statsRows = () => [...container.querySelectorAll(".stats")].map((row) => [...row.querySelectorAll("[data-widget-id]")].map((el) => el.getAttribute("data-widget-id")));
  const status = () => manager!.dragOperation.status.current;

  async function pickUp(id: string, event?: Event) {
    await act(async () => {
      manager!.actions.start({ source: id, coordinates: { x: 4, y: 4 }, event });
    });
    await settle();
    expect(status()).toBe("dragging");
  }
  async function hoverOver(id: string | null) {
    // Not awaited inside act: the library waits for React to render, and act renders when its callback returns.
    await act(async () => {
      void manager!.actions.setDropTarget(id);
    });
    await settle();
  }
  async function letGo(canceled: boolean) {
    await act(async () => {
      manager!.actions.stop({ canceled });
    });
    await settle();
  }
  const ORDER = ids("income", "cash", "spending", "runway");

  it("draws the live order on every hover, in React's own tree, never leaving a card under the wrong row (D-007)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    expect(seen()).toEqual(["cash", "spending", "income", "runway"]);
    // income left the shared stats row: it is not still sitting inside the row it started in.
    expect(statsRows()).toEqual([["cash"], ["income"]]);
    await hoverOver("cash");
    expect(seen()).toEqual(["income", "cash", "spending", "runway"]);
    expect(statsRows()).toEqual([["income", "cash"]]);
    await hoverOver("runway");
    expect(seen()).toEqual(["cash", "spending", "runway", "income"]);
    expect(onCommit).not.toHaveBeenCalled();
    await letGo(true);
  });

  // D-016: in jsdom the library's optimistic sorting plugin is inert whether on or off, so the test above cannot catch it
  // coming back. This pins the cause: every card is registered with the keyboard plugin only, never the library default.
  it("registers every card with exactly the keyboard plugin and nothing else, so the library's optimistic sorting plugin stays off (D-007, D-016)", async () => {
    sortableInputs.length = 0;
    await mount(ORDER);
    expect(sortableInputs.length).toBeGreaterThan(0);
    for (const input of sortableInputs) {
      expect(input.plugins).toEqual([SortableKeyboardPlugin]);
      expect(input.plugins![0]).toBe(SortableKeyboardPlugin);
    }
  });

  it("never moves a card on screen itself: the library's own sorting plugin is off (D-007)", async () => {
    const moved = vi.spyOn(Element.prototype, "insertAdjacentElement");
    await mount(ORDER);
    await pickUp("income");
    await hoverOver("spending");
    await hoverOver("runway");
    expect(moved).not.toHaveBeenCalled();
    await letGo(true);
  });

  it("commits exactly once, on drop inside the list, with the live order and the held card", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    await hoverOver("runway");
    expect(onCommit).not.toHaveBeenCalled();
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("cash", "spending", "runway", "income"), "income");
  });

  it("after a cross-row drop and a re-render with the saved order, removing a card does not throw and leaves no ghost or duplicate (D-007)", async () => {
    const committed: WidgetId[][] = [];
    await mount(ORDER, { onCommit: (next) => committed.push(next) });
    await pickUp("income");
    await hoverOver("spending");
    await letGo(false);
    const saved = committed[0];
    await mount(saved);
    expect(seen()).toEqual(saved);
    expect(statsRows()).toEqual([["cash"], ["income"]]);
    await mount(saved.filter((id) => (id as string) !== "income"));
    expect(seen()).toEqual(["cash", "spending", "runway"]);
    expect(new Set(seen()).size).toBe(seen().length);
    await mount(saved.filter((id) => (id as string) !== "income" && (id as string) !== "cash"));
    expect(seen()).toEqual(["spending", "runway"]);
  });

  it("gives the held card both the dimmed and the outlined class while it is held, and none afterwards (D-008)", async () => {
    await mount(ORDER);
    const el = (id: string) => container.querySelector(`[data-widget-id="${id}"]`) as HTMLElement;
    await pickUp("income");
    await hoverOver("spending");
    expect(el("income").classList.contains("dashboard-widget-dragging")).toBe(true);
    expect(el("income").classList.contains("dashboard-drop-target")).toBe(true);
    expect(el("cash").classList.contains("dashboard-widget-dragging")).toBe(false);
    expect(el("spending").classList.contains("dashboard-drop-target")).toBe(false);
    await letGo(true);
    expect(container.querySelector(".dashboard-widget-dragging, .dashboard-drop-target")).toBeNull();
  });

  it("ignores hovering the held card itself and clearing the target", async () => {
    await mount(ORDER);
    await pickUp("income");
    await hoverOver("income");
    await hoverOver(null);
    expect(seen()).toEqual(ORDER);
    await letGo(false);
  });

  it("Esc / cancel puts the cards back and calls nothing", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    await hoverOver("runway");
    expect(seen()).not.toEqual(ORDER);
    await letGo(true);
    expect(seen()).toEqual(ORDER);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("dropping outside the list puts the cards back and saves nothing, and the next drag still works", async () => {
    const onCommit = vi.fn();
    outside();
    listRef.current = listEl as unknown as HTMLElement;
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    await letGo(false);
    expect(seen()).toEqual(ORDER);
    expect(onCommit).not.toHaveBeenCalled();
    expect(status()).toBe("idle");
    inside();
    listRef.current = listEl as unknown as HTMLElement;
    await pickUp("cash");
    await hoverOver("runway");
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("income", "spending", "runway", "cash"), "cash");
  });

  it("commits when the list moved during the drag and the pointer is still over where it was at the start (D-021)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    outside();
    listRef.current = listEl as unknown as HTMLElement;
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("cash", "spending", "income", "runway"), "income");
  });

  it("restores and saves nothing when the pointer is outside the list both at the start and at the release (D-021)", async () => {
    const onCommit = vi.fn();
    outside();
    listRef.current = listEl as unknown as HTMLElement;
    await mount(ORDER, { onCommit });
    await pickUp("income");
    await hoverOver("spending");
    listEl = { getBoundingClientRect: () => ({ left: 700, top: 700, right: 800, bottom: 800 }) };
    listRef.current = listEl as unknown as HTMLElement;
    await letGo(false);
    expect(seen()).toEqual(ORDER);
    expect(onCommit).not.toHaveBeenCalled();
  });

  // D-024: the list's start rectangle is a viewport rectangle, so a scroll during the drag has to be allowed for.
  // The list sits inside a scrolling parent; its rectangle is read live from the stub below.
  function scrolledList(scrollAtStart: number, rectAtStart: { top: number; bottom: number }) {
    const scroller = document.createElement("div");
    const el = document.createElement("div");
    scroller.appendChild(el);
    container.appendChild(scroller);
    scroller.scrollTop = scrollAtStart;
    let rect = { left: 0, right: 100, ...rectAtStart };
    el.getBoundingClientRect = () => rect as DOMRect;
    listRef.current = el;
    return {
      scrollTo: (top: number, nextRect: { top: number; bottom: number }) => {
        scroller.scrollTop = top;
        rect = { left: 0, right: 100, ...nextRect };
      },
    };
  }

  it("restores and saves nothing when the page scrolled back during the drag and the pointer is over the title (D-024)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    // Started with the page scrolled 700 px: the list covered the pointer at (4,4) in viewport coordinates.
    const page = scrolledList(700, { top: -510, bottom: 2334 });
    await pickUp("income");
    await hoverOver("spending");
    // Scrolled back to the top while held: the list now starts at 328, so (4,4) is over the title, not the list.
    page.scrollTo(0, { top: 328, bottom: 3172 });
    await letGo(false);
    expect(seen()).toEqual(ORDER);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits once when the page scrolled during the drag and the pointer is inside the list at the release (D-024)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    const page = scrolledList(700, { top: -510, bottom: 2334 });
    await pickUp("income");
    await hoverOver("spending");
    page.scrollTo(0, { top: 0, bottom: 100 });
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("cash", "spending", "income", "runway"), "income");
  });

  it("commits when the page scrolled a little and the pointer is still over where the list was, though the list rectangle moved (D-021 with a scroll)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    const page = scrolledList(0, { top: 0, bottom: 100 });
    await pickUp("income");
    await hoverOver("spending");
    // Scrolled 20 px down: the list moved up 20 px, so it now ends at 80; the start rectangle, moved with the page,
    // still covers (4,4) only through the D-021 start rule when the list itself no longer does.
    page.scrollTo(20, { top: 300, bottom: 400 });
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("counts a scroll of the whole page once, not twice (D-028)", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    const el = document.createElement("div");
    container.appendChild(el);
    let rect = { left: 0, right: 100, top: 100, bottom: 110 };
    el.getBoundingClientRect = () => rect as DOMRect;
    listRef.current = el;
    await pickUp("income");
    await hoverOver("spending");
    // The page scrolled 100 px while held. As in a browser, the window and the root element report the same scroll.
    // The list now sits at 0..10 (it moved up 100) and the pointer at (4,4) is over it only through the start rule
    // if the start rectangle is moved by 100; moved by 200 it would no longer cover the pointer.
    rect = { left: 0, right: 100, top: 500, bottom: 510 };
    Object.defineProperty(window, "scrollY", { value: 100, configurable: true });
    document.documentElement.scrollTop = 100;
    try {
      await letGo(false);
    } finally {
      delete (window as unknown as Record<string, unknown>).scrollY;
      document.documentElement.scrollTop = 0;
    }
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("a keyboard drop commits whatever the pointer position says (it has no pointer)", async () => {
    const onCommit = vi.fn();
    outside();
    listRef.current = listEl as unknown as HTMLElement;
    await mount(ORDER, { onCommit });
    await pickUp("income", new KeyboardEvent("keydown", { key: " " }));
    await hoverOver("spending");
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it("keeps a hidden card in its slot and never targets it, and the live order counts visible cards", async () => {
    const order = ids("income", "safe_to_spend", "cash", "spending");
    const onCommit = vi.fn();
    await mount(order, { onCommit });
    expect(seen()).toEqual(["income", "cash", "spending"]);
    await pickUp("income");
    await hoverOver("spending");
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("cash", "safe_to_spend", "spending", "income"), "income");
  });

  // D-018: the hidden card is registered (disabled) here, so hovering it is something the library can really report.
  it("hovering a hidden card changes nothing and never moves the held card into its slot", async () => {
    const order = ids("income", "safe_to_spend", "cash", "spending");
    const onCommit = vi.fn();
    await mount(order, { onCommit, renderHidden: true });
    expect(seen()).toEqual(["income", "safe_to_spend", "cash", "spending"]);
    await pickUp("income");
    await hoverOver("spending");
    expect(seen()).toEqual(["cash", "safe_to_spend", "spending", "income"]);
    await hoverOver("safe_to_spend");
    expect(seen()).toEqual(["cash", "safe_to_spend", "spending", "income"]);
    await letGo(false);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(ids("cash", "safe_to_spend", "spending", "income"), "income");
  });

  it("does not commit when the card ends up where it started", async () => {
    const onCommit = vi.fn();
    await mount(ORDER, { onCommit });
    await pickUp("spending");
    await hoverOver("runway");
    await hoverOver("cash");
    expect(seen()).toEqual(["income", "spending", "cash", "runway"]);
    await hoverOver(null);
    await hoverOver("cash");
    expect(seen()).toEqual(ORDER);
    await letGo(false);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("keeps the other cards, the live region and their state across a hover and a cancel (D-009: no rebuild)", async () => {
    await mount(ORDER);
    const runwayProbe = container.querySelector('[data-probe="runway"]') as HTMLElement;
    const announcer = container.querySelector("[data-announcer]");
    await act(async () => runwayProbe.click());
    await pickUp("income");
    await hoverOver("spending");
    await letGo(true);
    expect(container.querySelector('[data-probe="runway"]')).toBe(runwayProbe);
    expect(runwayProbe.textContent).toBe("1");
    expect(container.querySelector("[data-announcer]")).toBe(announcer);
    expect(mounts.runway).toBe(1);
    // Same after a drop outside the list.
    outside();
    listRef.current = listEl as unknown as HTMLElement;
    await pickUp("income");
    await hoverOver("spending");
    await letGo(false);
    expect(container.querySelector('[data-probe="runway"]')).toBe(runwayProbe);
    expect(container.querySelector("[data-announcer]")).toBe(announcer);
    expect(mounts.runway).toBe(1);
  });
});

// A drag in flight must end cleanly when Customize is left, a preset is applied or the held card is removed
// (VS-151 review focus 6, D-009, D-010). These use a real drag and the real stop; the pure decision is pinned too.
describe("shouldCancelDrag", () => {
  const visible = ids("income", "runway", "spending");
  const base = { dragging: true, sourceId: "runway", disabled: false, visible, orderChanged: false };
  it("cancels when dragging is switched off", () => {
    expect(shouldCancelDrag({ ...base, disabled: true })).toBe(true);
  });
  it("cancels when the held card is no longer in the visible list", () => {
    expect(shouldCancelDrag({ ...base, sourceId: "gone" })).toBe(true);
    expect(shouldCancelDrag({ ...base, sourceId: "safe_to_spend" })).toBe(true);
  });
  it("cancels when the saved order changed under the drag, even with the held card still visible", () => {
    expect(shouldCancelDrag({ ...base, orderChanged: true })).toBe(true);
  });
  it("leaves a drag of a card that is still there alone, and does nothing when no drag is running", () => {
    expect(shouldCancelDrag(base)).toBe(false);
    expect(shouldCancelDrag({ ...base, dragging: false, sourceId: null, disabled: true, orderChanged: true })).toBe(false);
  });
});

describe("DashboardSortable cancels a drag in flight", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  let manager: ReturnType<typeof useDragDropManager> = null;
  function Grab() {
    manager = useDragDropManager();
    return null;
  }
  const inList = { current: { getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 100 }) } } as unknown as RefObject<HTMLElement | null>;
  const seen = () => [...container.querySelectorAll("[data-widget-id]")].map((el) => el.getAttribute("data-widget-id"));

  async function draw(order: WidgetId[], disabled: boolean, onCommit = vi.fn(), isHidden: (id: WidgetId) => boolean = hidden) {
    await act(async () => {
      root.render(
        <DashboardSortable order={order} disabled={disabled} isHidden={isHidden} labelOf={labelOf} listRef={inList} onCommit={onCommit}>
          {(drawn) => (
            <>
              <Grab />
              {drawn.filter((id) => !isHidden(id)).map((id) => (
                <SortableCard key={id} id={id}>{({ cardRef }) => <section ref={cardRef} data-widget-id={id} />}</SortableCard>
              ))}
            </>
          )}
        </DashboardSortable>,
      );
    });
  }
  async function holdRunwayOverSpending() {
    await act(async () => {
      manager!.actions.start({ source: "runway", coordinates: { x: 4, y: 4 } });
    });
    await settle();
    await act(async () => {
      void manager!.actions.setDropTarget("spending");
    });
    await settle();
    expect(manager!.dragOperation.status.current).toBe("dragging");
    expect(seen()).toEqual(["income", "spending", "runway"]);
  }
  const ORDER = ids("income", "runway", "spending");

  it("stops the drag as cancelled, once, saving nothing and restoring the cards, when dragging is switched off", async () => {
    const onCommit = vi.fn();
    await draw(ORDER, false, onCommit);
    await settle();
    const stop = vi.spyOn(manager!.actions, "stop");
    await holdRunwayOverSpending();
    // Two renders before the library has finished stopping (its status flips later): the guard runs for both.
    const sync = (order: WidgetId[]) =>
      act(() => {
        root.render(
          <DashboardSortable order={order} disabled isHidden={hidden} labelOf={labelOf} listRef={inList} onCommit={onCommit}>
            {(drawn) => (
              <>
                <Grab />
                {drawn.map((id) => (
                  <SortableCard key={id} id={id}>{({ cardRef }) => <section ref={cardRef} data-widget-id={id} />}</SortableCard>
                ))}
              </>
            )}
          </DashboardSortable>,
        );
      });
    sync(ORDER);
    expect(manager!.dragOperation.status.current).toBe("dragging");
    sync(ids("spending", "income", "runway"));
    await settle();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledWith({ canceled: true });
    expect(manager!.dragOperation.status.current).toBe("idle");
    expect(seen()).toEqual(["spending", "income", "runway"]);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("stops the drag as cancelled when the held card is removed from the layout", async () => {
    const onCommit = vi.fn();
    await draw(ORDER, false, onCommit);
    await settle();
    const stop = vi.spyOn(manager!.actions, "stop");
    await holdRunwayOverSpending();
    await draw(ids("income", "spending"), false, onCommit);
    await settle();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(manager!.dragOperation.status.current).toBe("idle");
    expect(seen()).toEqual(["income", "spending"]);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("stops the drag as cancelled when the saved order changes under it with the held card still visible (preset applied)", async () => {
    const onCommit = vi.fn();
    await draw(ORDER, false, onCommit);
    await settle();
    const stop = vi.spyOn(manager!.actions, "stop");
    await holdRunwayOverSpending();
    await draw(ids("spending", "income", "runway"), false, onCommit);
    await settle();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(manager!.dragOperation.status.current).toBe("idle");
    // The cards show the new saved order, not the live order the drag had built.
    expect(seen()).toEqual(["spending", "income", "runway"]);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("does not stop a drag when the parent re-renders with a new isHidden function or nothing relevant changed (D-010)", async () => {
    const onCommit = vi.fn();
    await draw(ORDER, false, onCommit);
    await settle();
    const stop = vi.spyOn(manager!.actions, "stop");
    await holdRunwayOverSpending();
    await draw(ORDER, false, onCommit, (id) => hidden(id)); // a new function each render
    await draw([...ORDER], false, onCommit, (id) => hidden(id)); // a new array with the same contents
    await settle();
    expect(stop).not.toHaveBeenCalled();
    expect(manager!.dragOperation.status.current).toBe("dragging");
    await act(async () => {
      manager!.actions.stop({ canceled: true });
    });
    await settle();
  });

  it("does nothing when dragging is switched off and no drag is running", async () => {
    await draw(ORDER, false);
    await settle();
    const stop = vi.spyOn(manager!.actions, "stop");
    await draw(ORDER, true);
    await settle();
    expect(stop).not.toHaveBeenCalled();
  });
});
