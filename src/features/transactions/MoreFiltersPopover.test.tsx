// @vitest-environment jsdom
// The "Has receipts" filter (VS-47).
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MoreFiltersPopover } from "./MoreFiltersPopover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("has a Has receipts box that counts as an active filter and is cleared by Clear all", () => {
  const onSet = vi.fn();
  const base = { filterFrom: "", onSetFrom: () => {}, filterTo: "", onSetTo: () => {}, filterTag: "all", allTags: [], onSetTag: () => {} };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<MoreFiltersPopover {...base} onlyWithReceipts={false} onSetOnlyWithReceipts={onSet} />));
  act(() => container.querySelector<HTMLButtonElement>(".account-filter-toggle")!.click());
  const box = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  expect(box().closest("label")?.textContent).toContain("Has receipts");
  act(() => box().click());
  expect(onSet).toHaveBeenLastCalledWith(true);

  act(() => root.render(<MoreFiltersPopover {...base} onlyWithReceipts onSetOnlyWithReceipts={onSet} />));
  expect(container.querySelector(".account-filter-toggle")?.textContent).toContain("1 filter active");
  const clear = [...container.querySelectorAll("button")].find((b) => b.textContent === "Clear all")!;
  act(() => clear.click());
  expect(onSet).toHaveBeenLastCalledWith(false);
});
