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

  // A card with a list is styled by `:has(...)` rules; with nothing to list those stop matching.
  const declarations = (body: string) => Object.fromEntries(body.split(";").filter((d) => d.includes(":")).map((d) => [d.slice(0, d.indexOf(":")).trim(), d.slice(d.indexOf(":") + 1).trim()]));
  const only = (found: { selector: string; body: string }[]) => {
    expect(found).toHaveLength(1);
    return declarations(found[0].body);
  };

  it.each(["light", "dark"])("styles an empty Insights card like a filled one in %s", (theme) => {
    const themed = rules(defaultCss).filter((r) => r.selector.startsWith(`:root[data-palette="transparent"][data-theme="${theme}"]`));
    const filled = themed.filter((r) => r.selector.includes(":has(> :is(") && r.selector.includes(".insights-list"));
    const filledCard = only(filled.filter((r) => !r.selector.endsWith("> .card-head")));
    const filledHead = only(filled.filter((r) => r.selector.endsWith("> .card-head")));
    const emptyCard = only(themed.filter((r) => r.selector.endsWith('[data-widget-id="insights"] > .card')));
    const emptyHead = only(themed.filter((r) => r.selector.endsWith('[data-widget-id="insights"] > .card > .card-head')));
    expect(emptyCard).toEqual(filledCard);
    // Background, margin, padding and corners already reach every Insights header; these three did not.
    const { color, "border-bottom": borderBottom, "font-weight": fontWeight } = filledHead;
    expect(emptyHead).toEqual({ color, "border-bottom": borderBottom, "font-weight": fontWeight });
  });

  it("gives an empty To do card everything a filled one gets, which is the height only", () => {
    const filled = rules(defaultCss).filter((r) => r.selector.includes(".todo-list") && r.selector.endsWith("> h2)"));
    const always = rules(defaultCss).filter((r) => r.selector.endsWith('[data-widget-id="insights"]) > .card > .card-head'));
    expect(only(always)).toEqual(only(filled));
    // No other list rule names the To do list except the one sizing buttons inside a header, and To do has none there.
    const others = rules(defaultCss).filter((r) => r.selector.includes(".todo-list") && !r.selector.endsWith("> h2)"));
    expect(others.map((r) => r.selector.endsWith(":is(button,select)"))).toEqual([true]);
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
