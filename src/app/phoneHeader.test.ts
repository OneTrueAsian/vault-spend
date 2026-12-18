// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { hideHeaderWhileScrolling } from "./phoneHeader";

let stop = () => {};
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const hidden = () => document.documentElement.hasAttribute("data-header-hidden");
function scroll(element: Element, top: number) {
  element.scrollTop = top;
  element.dispatchEvent(new Event("scroll"));
}

test("the top bar hides while scrolling down and returns on scrolling up or stopping", () => {
  document.body.innerHTML = '<div class="main"></div><div class="elsewhere"></div>';
  const page = document.querySelector(".main")!;
  stop = hideHeaderWhileScrolling();
  scroll(page, 20);
  expect(hidden()).toBe(false);
  scroll(page, 200);
  expect(hidden()).toBe(true);
  scroll(page, 150);
  expect(hidden()).toBe(false);
  scroll(page, 400);
  expect(hidden()).toBe(true);
  vi.advanceTimersByTime(700);
  expect(hidden()).toBe(false);
  // A list scrolling inside a pop-up or the menu leaves the bar alone.
  scroll(document.querySelector(".elsewhere")!, 300);
  expect(hidden()).toBe(false);
});
