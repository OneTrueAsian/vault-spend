import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PointerActivationConstraints } from "@dnd-kit/dom";
import { pointerActivation } from "./DashboardSortable";

// Guards for the dashboard drag styles (VS-151): only the grip may capture touch, so the page keeps scrolling when a
// finger starts on a card body; the drag highlight stops animating for people who ask for reduced motion.

const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "");
const files = ["DashboardCards.css", "DashboardLayout.css", "FirstRunChecklist.css"];
const cards = stripComments(readFileSync(new URL("./DashboardCards.css", import.meta.url), "utf8"));

// The constraint classes keep their settings in a protected `options` field.
const optionsOf = (constraint: unknown) => (constraint as { options: object }).options;

/** Every top-level or media-nested rule as [selector, body]. */
function rules(css: string): Array<[string, string]> {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]] as [string, string]);
}

describe("Dashboard drag styles (VS-151)", () => {
  it("gives touch-action: none to the grip button", () => {
    const grip = rules(cards).filter(([sel, body]) => /(^|,)\s*[^,]*\.dashboard-widget-grip\s*$/.test(sel) && /touch-action:\s*none/.test(body));
    expect(grip.length).toBeGreaterThan(0);
  });

  it("gives touch-action: none to nothing else in the dashboard styles, so cards and the page keep scrolling", () => {
    for (const file of files) {
      const css = stripComments(readFileSync(new URL(`./${file}`, import.meta.url), "utf8"));
      for (const [selector, body] of rules(css)) {
        if (/touch-action:\s*none/.test(body)) expect(selector, `${file}: ${selector}`).toMatch(/^[^,]*\.dashboard-widget-grip$/);
      }
    }
  });

  it("stops the drag highlight animating under prefers-reduced-motion", () => {
    const start = cards.indexOf("@media (prefers-reduced-motion: reduce)");
    expect(start).toBeGreaterThan(-1);
    const block = cards.slice(start);
    expect(block).toMatch(/\.dashboard-widget-dragging[^{]*\{[^}]*transition:\s*none/);
    expect(block).toMatch(/\.dashboard-drop-target\s*\{[^}]*transition:\s*none/);
  });

  it("starts mouse and pen drags after 5 px, and touch drags after a 220 ms press that tolerates 8 px", () => {
    const touch = pointerActivation({ pointerType: "touch" } as PointerEvent);
    expect(touch).toHaveLength(1);
    expect(touch![0]).toBeInstanceOf(PointerActivationConstraints.Delay);
    expect(optionsOf(touch![0])).toMatchObject({ value: 220, tolerance: 8 });
    for (const pointerType of ["mouse", "pen"]) {
      const c = pointerActivation({ pointerType } as PointerEvent);
      expect(c).toHaveLength(1);
      expect(c![0]).toBeInstanceOf(PointerActivationConstraints.Distance);
      expect(optionsOf(c![0])).toMatchObject({ value: 5 });
    }
  });
  it("keeps the drag preview a compact chip: fit-content width, a max-width and an ellipsis (D-022)", () => {
    const body = rules(cards).filter(([sel]) => sel === ".dashboard-drag-preview").map(([, b]) => b).join(";");
    expect(body).toMatch(/width:\s*fit-content/);
    expect(body).toMatch(/max-width:\s*\d/);
    expect(body).toMatch(/overflow:\s*hidden/);
    expect(body).toMatch(/text-overflow:\s*ellipsis/);
  });
  it("outlines a held card solid 2px in the accent colour in Default, so a solo card is not marked by dimming alone (D-027)", () => {
    // Default Customize already gives every card a dashed outline with a long selector, so the held-card rule has to name the
    // same palette and out-rank it.
    const held = rules(cards).filter(([sel]) => /\.dashboard-widget-customizing\.dashboard-widget-dragging\.dashboard-drop-target\s*$/.test(sel));
    expect(held.length).toBeGreaterThan(0);
    for (const [sel, body] of held) {
      expect(sel).toMatch(/^:root\[data-palette="transparent"\]/);
      expect(body).toMatch(/outline:\s*2px solid var\(--accent\)/);
    }
  });
  it("makes every control in the narrow-window reorder list at least 44px tall", () => {
    const sized = rules(cards).filter(([sel, body]) => /\.dashboard-reorder-actions/.test(sel) && /min-height:\s*44px/.test(body)).map(([sel]) => sel).join(",");
    expect(sized).toMatch(/\.dashboard-reorder-actions button/);
    // The shared 36px field rule counts as (0,3,1) through .account-filter-toggle, so the menu rule needs a fourth class to win.
    expect(sized).toMatch(/\.dashboard-reorder-list \.dashboard-reorder-actions \.menu-select-toggle\.account-filter-toggle/);
  });
});
