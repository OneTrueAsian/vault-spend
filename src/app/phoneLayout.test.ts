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

// The iPhone's own web view shrinks innerHeight along with the visible area when the keyboard opens.
test("the keyboard is noticed when the window shrinks with it", () => {
  const viewport = Object.assign(new EventTarget(), { height: 900 });
  window.scrollTo = vi.fn();
  Object.defineProperty(window, "innerHeight", { value: 900, configurable: true });
  document.body.innerHTML = "<input>";
  const box = document.querySelector("input")!;
  box.scrollIntoView = vi.fn();
  box.focus();
  followKeyboard(viewport as unknown as VisualViewport);
  Object.defineProperty(window, "innerHeight", { value: 461, configurable: true });
  viewport.height = 461;
  viewport.dispatchEvent(new Event("resize"));
  expect(document.documentElement.style.getPropertyValue("--visible-height")).toBe("461px");
  expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  document.documentElement.style.removeProperty("--visible-height");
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

// iOS sizes the page when it first loads, so asking for the whole screen later leaves a blank band.
test("the page asks for the whole screen from the start", () => {
  expect(readFileSync("index.html", "utf8")).toMatch(/name="viewport" content="[^"]*viewport-fit=cover/);
});

test("the strip behind the clock beats the styles that hide or repaint it", () => {
  const rule = readFileSync("src/app/Phone.css", "utf8").match(/:root\[data-phone\] \.app-shell::before \{[^}]*\}/)![0];
  expect(rule).toContain("display: block !important");
  expect(rule).toContain("background: var(--bg) !important");
});

test("a tap on plain page reaches the lists that close on a press outside them", () => {
  expect(readFileSync("src/app/Phone.css", "utf8")).toMatch(/:root\[data-phone\] #root \{\s*cursor: pointer;/);
});

test("a style cannot blur the status cover away", async () => {
  const { readFileSync } = await import("node:fs");
  expect(readFileSync("src/app/Phone.css", "utf8")).toMatch(/\.app-shell::before \{[^}]*filter: none !important;/);
});

// Without this, iOS shrinks the page to fit inside the clock and home bar, leaving a blank band.
test("the phone app stops iOS from shrinking the page inside the safe areas", () => {
  const native = readFileSync("src-tauri/src/lib.rs", "utf8");
  expect(native).toContain("draw_edge_to_edge(&window)?");
  expect(native).toContain("const NEVER: isize = 2;");
  expect(native).toContain("setContentInsetAdjustmentBehavior: NEVER");
});

// Drawing edge to edge means every full screen has to keep itself clear of the clock and home bar.
test("the first-run legal notice stays clear of the clock", () => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  expect(css).toMatch(/:root\[data-phone\] :is\(\.launch-error, \.profile-gate, \.legal-notice\) \{[^}]*safe-area-inset-top/);
});

test("text scrolled on a full screen passes behind a cover, not through the clock", () => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  const rule = css.match(/:root\[data-phone\] :is\(\.launch-error, \.profile-gate, \.legal-notice\)::before \{[^}]*\}/)?.[0] ?? "";
  expect(rule).toContain("position: fixed");
  expect(rule).toContain("height: env(safe-area-inset-top)");
  expect(rule).toContain("background: var(--bg)");
});

test("turned sideways, the menu clears the camera cutout and scrolls as one list", () => {
  const css = readFileSync("src/app/Phone.css", "utf8");
  expect(css).toMatch(/\.sidebar-expanded \.sidebar \{[^}]*padding-left: env\(safe-area-inset-left\)/);
  expect(css).toMatch(/@media \(max-height: 500px\) \{[\s\S]*?\.sidebar-expanded \.sidebar \{\s*overflow-y: auto;/);
});

test("every number field asks the phone for a number keypad", () => {
  const fields: [file: string, value: string, mode: string][] = [
    ["features/reports/DebtPayoffPlanner", 'defaultValue={a.interest_rate ?? ""}', "decimal"],
    ["features/reports/DebtPayoffPlanner", 'value={minimums[a.id] ?? ""}', "decimal"],
    ["features/reports/DebtPayoffPlanner", "value={extraPayment}", "decimal"],
    ["features/investments/InvestmentsView", "value={monthlyContribution}", "decimal"],
    ["features/investments/InvestmentsView", "value={annualReturnPct}", "decimal"],
    ["features/investments/InvestmentsView", "value={newPercent}", "decimal"],
    ["features/transactions/AccountDetailView", "value={statementStart}", "decimal"],
    ["features/transactions/NewAccountDialog", "value={mask}", "numeric"],
    ["features/transactions/AccountEditDialog", "value={mask}", "numeric"],
  ];
  const missing = fields.filter(([file, value, mode]) => {
    const source = readFileSync(`src/${file}.tsx`, "utf8");
    const at = source.indexOf(value);
    const tag = source.slice(source.lastIndexOf("<input", at), source.indexOf("/>", at));
    return at < 0 || !tag.includes(`inputMode="${mode}"`);
  });
  expect(missing).toEqual([]);
});

test("side-by-side fields line up by their tops, so a +/− button under one doesn't shift its neighbor", () => {
  expect(readFileSync("src/app/Phone.css", "utf8")).toMatch(/\.labeled-field-form \{\s*align-items: flex-start;/);
});

test("the figures under a form stand clear of its last +/− button", () => {
  expect(readFileSync("src/app/Phone.css", "utf8")).toMatch(/\.labeled-field-form \+ \.stats \{\s*margin-top: /);
});
