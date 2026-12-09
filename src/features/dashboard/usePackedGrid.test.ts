// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { packGrid } from "./usePackedGrid";

// jsdom does no layout, so these tests give each child a height and a parent gap by hand and watch what the
// packer writes. Where the cards really land is checked on screen (the VS-113 desktop specs).
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed = new Set<Element>();
  disconnected = false;
  constructor(private callback: (entries: { target: Element }[]) => void) {
    FakeResizeObserver.instances.push(this);
  }
  observe(el: Element) { this.observed.add(el); }
  disconnect() { this.observed.clear(); this.disconnected = true; }
  fire(...targets: Element[]) { this.callback(targets.map((target) => ({ target }))); }
}

function build(heights: number[], gap = "16px") {
  const parent = document.createElement("div");
  parent.style.rowGap = gap;
  const grid = document.createElement("div");
  parent.append(grid);
  document.body.append(parent);
  const cards = heights.map((h) => {
    const el = document.createElement("div");
    Object.defineProperty(el, "offsetHeight", { configurable: true, value: h });
    grid.append(el);
    return el;
  });
  return { parent, grid, cards };
}

afterEach(() => {
  document.body.innerHTML = "";
  FakeResizeObserver.instances = [];
  vi.unstubAllGlobals();
});

describe("packing the Dashboard grid", () => {
  it("gives every card as many one-pixel rows as its height plus the gap, so later cards can fill the space under a short one", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { grid, cards } = build([100, 220.4, 0]);
    packGrid(grid);
    expect(cards.map((c) => c.style.gridRowEnd)).toEqual(["span 116", "span 237", "span 16"]);
  });

  it("measures again when a card changes height, and when a card is added", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { grid, cards } = build([100]);
    packGrid(grid);
    const [observer] = FakeResizeObserver.instances;
    Object.defineProperty(cards[0], "offsetHeight", { configurable: true, value: 300 });
    observer.fire(cards[0]);
    expect(cards[0].style.gridRowEnd).toBe("span 316");

    const added = document.createElement("div");
    Object.defineProperty(added, "offsetHeight", { configurable: true, value: 50 });
    grid.append(added);
    return Promise.resolve().then(() => {
      expect(added.style.gridRowEnd).toBe("span 66");
      expect(FakeResizeObserver.instances.at(-1)!.observed.has(added)).toBe(true);
    });
  });

  it("stops watching when the grid goes away", () => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    const { grid } = build([100]);
    const stop = packGrid(grid);
    stop();
    expect(FakeResizeObserver.instances.every((o) => o.disconnected)).toBe(true);
  });

  it("still measures once where there is no ResizeObserver", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    const { grid, cards } = build([40], "0px");
    expect(() => packGrid(grid)).not.toThrow();
    expect(cards[0].style.gridRowEnd).toBe("span 40");
  });
});
