// Test support for the dashboard drag tests (VS-151): jsdom has no layout, observers or animations, which the drag
// library touches when a drag really starts. A drag is started, hovered and stopped through the real drag manager
// (manager.actions.start / setDropTarget / stop), which fires the same events the pointer and keyboard sensors would.
import { vi } from "vitest";

/* eslint-disable @typescript-eslint/no-explicit-any */
class NoObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

/** Whether a media query matches a window `width` px wide: "reduce motion" always does, max-width ones by width, anything else not. */
function mediaMatches(query: string, width: number): boolean {
  if (/prefers-reduced-motion:\s*reduce/.test(query)) return true;
  const max = /max-width:\s*(\d+)px/.exec(query);
  return max ? width <= Number(max[1]) : false;
}

/** Browser features the library needs while a drag runs. Safe to call more than once. */
export function installDragStubs(): void {
  (globalThis as any).IntersectionObserver ??= NoObserver;
  (globalThis as any).ResizeObserver ??= NoObserver;
  (document as any).elementFromPoint ??= () => null;
  (document as any).elementsFromPoint ??= () => [];
  (document as any).getAnimations ??= () => [];
  (Element.prototype as any).getAnimations ??= () => [];
  // "Reduce motion" on, so the library skips its drop animation. Every other query (a narrow window, say) does not match.
  (window as any).matchMedia ??= (query: string) => ({ matches: mediaMatches(query, 1200), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  (Element.prototype as any).animate ??= function () {
    const animation: any = { finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {}, removeEventListener() {}, currentTime: 0, effect: { getComputedTiming: () => ({}) } };
    animation.finished.then(() => animation.onfinish?.());
    return animation;
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Gives every card (an element with data-widget-id) its own fixed rectangle by id, wherever it sits, so the library's
 * own collision detection settles on the held card and does not fight the hovers a test makes by hand. Any other
 * element (the list, the overlay) gets the first card's box, so a pointer at (4, 4) is inside the list. Restore with vi.restoreAllMocks().
 */
export function stubCardRects(slots: string[]): void {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const x = Math.max(slots.indexOf(this.getAttribute("data-widget-id") ?? ""), 0) * 10;
    return { x, y: 0, left: x, top: 0, right: x + 8, bottom: 8, width: 8, height: 8, toJSON() {} } as DOMRect;
  });
}

/**
 * Replaces window.matchMedia with one that answers for a window `width` px wide and tells its listeners when
 * `setWidth` changes the answer, the way a resize would. Undo with vi.unstubAllGlobals().
 */
export function stubWindowWidth(width: number): { setWidth: (next: number) => void } {
  type Entry = { query: string; matches: boolean; listeners: Set<(e: { matches: boolean }) => void> };
  const entries: Entry[] = [];
  vi.stubGlobal("matchMedia", (query: string) => {
    const entry: Entry = { query, matches: mediaMatches(query, width), listeners: new Set() };
    entries.push(entry);
    return {
      get matches() {
        return entry.matches;
      },
      media: query,
      addEventListener: (_type: string, fn: (e: { matches: boolean }) => void) => entry.listeners.add(fn),
      removeEventListener: (_type: string, fn: (e: { matches: boolean }) => void) => entry.listeners.delete(fn),
      addListener: (fn: (e: { matches: boolean }) => void) => entry.listeners.add(fn),
      removeListener: (fn: (e: { matches: boolean }) => void) => entry.listeners.delete(fn),
    };
  });
  return {
    setWidth(next) {
      width = next;
      for (const entry of entries) {
        const matches = mediaMatches(entry.query, next);
        if (matches === entry.matches) continue;
        entry.matches = matches;
        for (const fn of [...entry.listeners]) fn({ matches });
      }
    },
  };
}
