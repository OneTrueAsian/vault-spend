import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// VS-122: the Dashboard layout (two-column To do / Insights, Safe to spend / Runway, spending table, spacing)
// lived in default.css behind data-palette="transparent", so Futuristic and Retro stacked everything full width.
const defaultCss = readFileSync(new URL("../../themes/default.css", import.meta.url), "utf8");
const layoutCss = readFileSync(new URL("./DashboardLayout.css", import.meta.url), "utf8");
const mainTsx = readFileSync(new URL("../../main.tsx", import.meta.url), "utf8");

const DASHBOARD_PAGE = ".page:has(> .reports-view > .dashboard-toolbar)";

function rules(css: string): { selector: string; body: string }[] {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));
}

describe("Dashboard layout is shared by every theme (VS-122)", () => {
  it("keeps no Dashboard layout rule behind the Default-only palette selector", () => {
    const stillDefaultOnly = rules(defaultCss).filter(
      (r) => r.selector.includes('data-palette="transparent"') && r.selector.includes(DASHBOARD_PAGE) && /display|grid-|padding|margin|gap|width/.test(r.body) && !/outline/.test(r.body),
    );
    expect(stillDefaultOnly.map((r) => r.selector)).toEqual([]);
  });

  it("styles the split cards by their own ids, with nothing left for the combined ones (VS-114)", () => {
    expect(layoutCss).not.toMatch(/trend_spending|budget_bills|insights-list/);
    expect(layoutCss).toMatch(/\[data-widget-id="month_budget"\]\s+\[data-dashboard-budget-group\]/);
    expect(layoutCss).toMatch(/\[data-widget-id="upcoming_bills"\]\s+\.suggested-row/);
    // To do holds one card and the budget banner now, so it is no longer a two-column grid.
    expect(rules(layoutCss).filter((r) => r.selector.includes('"needs_a_look"') && /grid-/.test(r.body))).toEqual([]);
  });

  it("gives Insights the same header band as To do in the Default theme", () => {
    const bands = rules(defaultCss).filter((r) => r.selector.includes('"needs_a_look"'));
    expect(bands.length).toBeGreaterThan(0);
    for (const r of bands) expect(r.selector).toContain('"insights"');
  });

  it("leaves card placement to the grid's widths, with the tile sizing moved onto the grid (VS-115)", () => {
    expect(layoutCss).not.toMatch(/dashboard-stat-row|grid-column|grid-template-columns/);
    expect(layoutCss).toMatch(/\.dashboard-grid \.stat-hero\s*\{[^}]*padding:\s*14px/);
  });

  it("keeps the To do and Insights header band the same height with nothing to list", () => {
    const always = rules(defaultCss).filter((r) => r.selector.includes('"needs_a_look"') && !r.selector.includes(":has(") && /min-height:\s*48px/.test(r.body));
    expect(always).toHaveLength(1);
    expect(always[0].selector).toMatch(/\[data-widget-id="insights"\]\) > \.card > \.card-head$/);
  });

  it("is scoped to the Dashboard page and to the light and dark modes, never to one palette", () => {
    const dashboardRules = rules(layoutCss);
    expect(dashboardRules.length).toBeGreaterThan(20);
    for (const r of dashboardRules) {
      expect(r.selector).toContain(DASHBOARD_PAGE);
      expect(r.selector).not.toMatch(/data-palette="(transparent|futuristic|retro)"/);
      expect(r.selector).toMatch(/^:root\[data-palette\]:is\(\[data-theme="light"\],\[data-theme="dark"\]\)/);
    }
  });

  it("loads after default.css so Default keeps its place in the cascade", () => {
    const order = [...mainTsx.matchAll(/import "([^"]+\.css)";/g)].map((m) => m[1]);
    expect(order.indexOf("./features/dashboard/DashboardLayout.css")).toBe(order.indexOf("./themes/default.css") + 1);
    expect(order.indexOf("./themes/default.css")).toBeGreaterThanOrEqual(0);
  });
});
