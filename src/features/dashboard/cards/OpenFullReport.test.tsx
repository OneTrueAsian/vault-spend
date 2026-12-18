// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OpenFullReport } from "./OpenFullReport";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const target = { page: "reports", tab: "income" } as const;
const link = () => container.querySelector<HTMLElement>(".clickable-row")!;

it("is a link the keyboard can reach, with the same words as before", () => {
  act(() => root.render(<OpenFullReport target={target} onOpen={vi.fn()} />));
  expect(link().getAttribute("role")).toBe("link");
  expect(link().tabIndex).toBe(0);
  expect(link().textContent).toBe("Open full report →");
});

it("opens the report on click, Enter and Space, the same way", () => {
  const onOpen = vi.fn();
  act(() => root.render(<OpenFullReport target={target} onOpen={onOpen} />));
  act(() => link().click());
  act(() => { link().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); });
  const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
  act(() => { link().dispatchEvent(space); });
  expect(space.defaultPrevented).toBe(true); // so Space does not also scroll the page
  expect(onOpen).toHaveBeenCalledTimes(3);
  for (const call of onOpen.mock.calls) expect(call).toEqual([target]);
  act(() => { link().dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true })); });
  expect(onOpen).toHaveBeenCalledTimes(3);
});
