import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// VS-160: the visible values view takes every color from theme variables, like the other shared chart pieces.
const css = readFileSync(new URL("./ChartValues.css", import.meta.url), "utf8");

describe("ChartValues.css", () => {
  it("uses no fixed hex, rgb or hsl colors", () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/i);
  });

  it("uses theme variables, and only ones that App.css defines", () => {
    const appCss = readFileSync(new URL("./App.css", import.meta.url), "utf8");
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(0);
    for (const name of used) expect(appCss, `${name} is defined`).toContain(`${name}:`);
  });

  it("scrolls sideways inside a bordered, full-width region", () => {
    const rule = css.match(/\.chart-values\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/overflow-x:\s*auto/);
    expect(rule).toMatch(/width:\s*100%/);
    expect(rule).toMatch(/border:\s*1px solid var\(--/);
  });

  it("styles the Show values button as a small link-style button with a visible theme-colored focus ring", () => {
    const rule = css.match(/button.chart-values-toggle\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/color:\s*var\(--text\)/);
    expect(rule).toMatch(/font-size:\s*12px/);
    expect(rule).toMatch(/text-decoration:\s*underline/);
    const focus = css.match(/button.chart-values-toggle:focus-visible[^{]*\{([^}]*)\}/)?.[1] ?? "";
    expect(focus).toMatch(/outline:\s*3px solid var\(--accent\)/);
  });

  it("keeps the visible table readable at 720px by scrolling inside its region", () => {
    expect(css).toMatch(/@media \(max-width:\s*720px\)\s*\{[^@]*.chart-values table\s*\{[^}]*min-width:/);
  });
});
