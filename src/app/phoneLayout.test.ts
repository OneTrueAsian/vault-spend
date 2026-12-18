// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, expect, test, vi } from "vitest";
import { applyPhoneLayout, followKeyboard, sidebarToggleName } from "./phoneLayout";

const viewport = () => document.querySelector('meta[name="viewport"]')!.getAttribute("content");
beforeEach(() => {
  document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
  delete document.documentElement.dataset.phone;
});

test("a phone gets the phone layout at natural size and no zooming in on text boxes", () => {
  applyPhoneLayout(true);
  expect(document.documentElement.dataset.phone).toBe("true");
  expect(viewport()).toBe("initial-scale=1, minimum-scale=1, maximum-scale=1, viewport-fit=cover");
});

test("the toggle is a menu button on a phone and keeps its desktop name elsewhere", () => {
  expect(sidebarToggleName(false, true)).toBe("Open menu");
  expect(sidebarToggleName(true, true)).toBe("Close menu");
  expect(sidebarToggleName(false, false)).toBe("Show names");
  expect(sidebarToggleName(true, false)).toBe("Hide names");
});

test("while the keyboard is up the app shrinks to the space above it and keeps the box in view", () => {
  const viewport = Object.assign(new EventTarget(), { height: 900 });
  const scrollTo = vi.fn();
  window.scrollTo = scrollTo;
  Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
  document.body.innerHTML = "<input>";
  const box = document.querySelector("input")!;
  box.scrollIntoView = vi.fn();
  box.focus();
  followKeyboard(viewport as unknown as VisualViewport);
  const height = () => document.documentElement.style.getPropertyValue("--visible-height");
  viewport.height = 520;
  viewport.dispatchEvent(new Event("resize"));
  expect(height()).toBe("520px");
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  expect(box.scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
  // iOS can also slide the page without changing its size.
  scrollTo.mockClear();
  viewport.dispatchEvent(new Event("scroll"));
  expect(scrollTo).toHaveBeenCalledWith(0, 0);
  viewport.height = 900;
  viewport.dispatchEvent(new Event("resize"));
  expect(height()).toBe("");
});

test("scrolling is left alone when no text box is in use, even if the visible area is shorter", () => {
  // A real iPhone: the status bar and home indicator leave the visible area over 100px short with no keyboard.
  const viewport = Object.assign(new EventTarget(), { height: 787 });
  const scrollTo = vi.fn();
  window.scrollTo = scrollTo;
  Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
  followKeyboard(viewport as unknown as VisualViewport);
  for (const body of ["<h1 tabindex='-1'>Legal notice</h1>", "<input type='checkbox'>", "<button>Continue</button>"]) {
    document.body.innerHTML = body;
    (document.body.firstElementChild as HTMLElement).focus();
    viewport.dispatchEvent(new Event("scroll"));
    viewport.dispatchEvent(new Event("resize"));
  }
  expect(scrollTo).not.toHaveBeenCalled();
  expect(document.documentElement.style.getPropertyValue("--visible-height")).toBe("");
});

test("a computer is left exactly as it was", () => {
  applyPhoneLayout(false);
  expect(document.documentElement.dataset.phone).toBeUndefined();
  expect(viewport()).toBe("width=device-width, initial-scale=1.0");
});

// The full screens scroll the whole page, which iOS draws the keyboard over. They have to end where
// the keyboard starts and scroll inside that, like dialogs do. The profile and lock screens use their
// own class, so both are checked.
test.each(["launch-error", "profile-gate"])("the .%s screens shrink to the space above the keyboard and scroll", (name) => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  const rule = css.match(new RegExp(`:root\\[data-phone\\] :is\\([^)]*\\.${name}[^)]*\\) \\{[^}]*\\}`))?.[0] ?? "";
  expect(rule).toContain("height: var(--visible-height, 100%)");
  expect(rule).toContain("overflow-y: auto");
});

// Five columns left the description about 90px on a phone, so names broke mid-word.
test("phone transaction rows stack, giving the description the free width", () => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  const rule = css.match(/\.ledger tbody tr\[data-payment-row\] \{[^}]*\}/)?.[0] ?? "";
  expect(rule).toContain("display: grid");
  expect(rule).toContain("grid-template-columns: 24px minmax(0, 1fr) auto");
});

const phoneRule = (selector: string) => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  const at = css.indexOf(`:root[data-phone] ${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("}", at));
};

// The diagram's labels sit in its side margins, off a phone's screen, so a phone lists the same figures.
test("a phone shows the income flow as a list instead of the diagram", () => {
  expect(phoneRule("[data-report-sankey] .table-scroll")).toContain("display: none");
  expect(phoneRule("[data-report-sankey] .sr-only")).toContain("position: static");
});

// Seven columns left each day about 50px, too narrow for a bill's name.
test("a phone's bill calendar lists only the days that have bills", () => {
  expect(phoneRule(".cal-grid")).toContain("flex-direction: column");
  expect(phoneRule(".cal-day:not(:has(.cal-item)):not(.cal-day-today)")).toContain("display: none");
});

test("a phone's account row keeps the name and balance on top and the actions underneath", () => {
  expect(phoneRule(".accounts-view .account-card")).toContain('"icon info end"');
});

// The themes' alternate-row fill is a square block edge to edge; a phone separates rows with a line.
test("phone lists and tables have no alternating row shading", () => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  for (const row of [".suggested-row", ".cat-row", ".ledger tbody tr", ".settings-quick-entry", ".breakdown-list li"]) expect(css).toContain(row);
  expect(css).toMatch(/\.suggested-row,[\s\S]*?background: transparent !important/);
  expect(css).not.toMatch(/tr\[data-payment-row\]:nth-child\(even\)/);
});
