import { useCallback, useRef } from "react";

/**
 * Lets the Dashboard's cards fill the space under a short card (VS-113).
 *
 * A plain grid makes every row as tall as its tallest card, so a short card beside a tall one leaves a hole that
 * nothing can enter. The grid is instead built from one-pixel rows (see `.dashboard-grid`), and each child is told
 * how many of them it needs: its own height plus the gap below it. With dense auto-placement, a later card then
 * takes the first spot it fits, which is under the short card.
 */
export function packGrid(grid: HTMLElement): () => void {
  const rowGap = () => parseFloat(getComputedStyle(grid.parentElement ?? grid).getPropertyValue("row-gap")) || 0;
  const measure = (el: HTMLElement, gap: number) => {
    el.style.gridRowEnd = `span ${Math.max(1, Math.ceil(el.offsetHeight + gap))}`;
  };
  const measureAll = () => {
    const gap = rowGap();
    for (const child of Array.from(grid.children)) measure(child as HTMLElement, gap);
  };

  measureAll();
  if (typeof ResizeObserver === "undefined") return () => {};

  const resize = new ResizeObserver((entries) => {
    const gap = rowGap();
    for (const entry of entries) measure(entry.target as HTMLElement, gap);
  });
  const watchChildren = () => {
    resize.disconnect();
    for (const child of Array.from(grid.children)) resize.observe(child);
    measureAll();
  };
  const mutation = new MutationObserver(watchChildren);
  mutation.observe(grid, { childList: true });
  watchChildren();
  return () => {
    resize.disconnect();
    mutation.disconnect();
  };
}

/** A ref callback for the grid element: packs it while it is on screen, and stops when it goes away. */
export function usePackedGrid() {
  const stop = useRef<(() => void) | null>(null);
  return useCallback((grid: HTMLElement | null) => {
    stop.current?.();
    stop.current = grid ? packGrid(grid) : null;
  }, []);
}
