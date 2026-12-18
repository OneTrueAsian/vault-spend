import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const cards = readFileSync(new URL("../DashboardCards.css", import.meta.url), "utf8");
const theme = readFileSync(new URL("../../../themes/default.css", import.meta.url), "utf8");

describe("Reports card styles (VS-118)", () => {
  it("keeps the focus outline of a scroll frame visible and lets it print in full", () => {
    expect(cards).toMatch(/\.report-table-scroll\.report-card-scroll:focus-visible \{ outline-offset: -2px; \}/);
    expect(cards).toContain("position: sticky; left: 0");
    expect(cards).toMatch(/.report-card-scroll > table.ledger {[^}]*overflow: clip/);
    // An overflow:hidden cell in an auto-layout table shrinks to nothing unless it has a real width.
    const first = cards.match(/:is\(th, td\):first-child \{([^}]*)\}/)![1];
    expect(first).toMatch(/box-sizing: border-box/);
    expect(first).toMatch(/min-width: 96px/);
    expect(first).toMatch(/width: 112px/);
    expect(first).toMatch(/max-width: 120px/);
    expect(cards).toMatch(/@media print \{[^}]*\.report-card-scroll \{ overflow: visible; \}/);
  });

  it("gives every Reports card, Net worth by person included, the head band and its sizing in the Default theme", () => {
    const lines = theme.split(/\r?\n/);
    const band = lines.filter((l) => l.includes("> .card > .card-head") && l.includes("background"));
    const sizing = lines.filter((l) => l.includes("box-sizing:border-box; min-height:48px") && l.includes('[data-widget-id="net_worth_by_member"] > .card > .card-head'));
    const buttons = lines.filter((l) => l.includes(":is(button,select)") && l.includes('[data-widget-id="net_worth_by_member"] > .card > .card-head'));
    expect(band).toHaveLength(2);
    for (const l of band) expect(l).toContain('[data-widget-id="net_worth_by_member"]');
    expect(sizing).toHaveLength(1);
    expect(buttons).toHaveLength(1);
  });

  it("sizes the Six months head like the other cards' heads in the Default theme (VS-119)", () => {
    const lines = theme.split(/\r?\n/).filter((l) => l.includes('[data-widget-id="net_worth_by_member"] > .card > .card-head') && !l.includes("background"));
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l).toContain('[data-widget-id="six_months"] > .card > .card-head');
  });

  it("lets This year vs. last year size its month column to the month names, so its table fits at one third width (VS-119)", () => {
    const rule = cards.match(/\[data-widget-id="cashflow_last_year"\] \.report-card-scroll > table\.ledger :is\(th, td\):first-child \{([^}]*)\}/);
    expect(rule?.[1]).toMatch(/width: auto/);
    expect(rule?.[1]).toMatch(/min-width: 0/);
  });

  it("wraps long kind names on Target allocation and sizes its columns to what they hold (VS-120)", () => {
    const scope = String.raw`\[data-widget-id="target_allocation"\] \.report-card-scroll > table\.ledger`;
    expect(cards).toMatch(new RegExp(scope + String.raw` \{ table-layout: auto; width: 100%; \}`));
    const kind = cards.match(new RegExp(scope + String.raw` td:first-child \{([^}]*)\}`))?.[1];
    expect(kind).toMatch(/white-space: normal/);
    expect(kind).toMatch(/overflow-wrap: anywhere/);
  });

  it("tints and sizes the Target allocation head like the other cards' heads in the Default theme (VS-120)", () => {
    const lines = theme.split(/\r?\n/).filter((l) => l.includes('[data-widget-id="net_worth_by_member"]') && l.includes("background"));
    expect(lines).toHaveLength(4);
    for (const l of lines) expect(l).toContain('[data-widget-id="target_allocation"]');
    const sizing = theme.split(/\r?\n/).find((l) => l.includes("box-sizing:border-box; min-height:48px") && l.includes('[data-widget-id="six_months"] > .card > .card-head'))!;
    expect(sizing).toContain('[data-widget-id="target_allocation"] > .card > .card-head');
  });

  it('lets " a month" drop under its amount in a narrow card, keeping the amount itself on one line (VS-121)', () => {
    expect(cards).toMatch(/\.card-stats \.stat-value \{ white-space: nowrap; \}/);
    expect(cards).toMatch(/\.card-stats \.stat-value-unit \{ white-space: normal; \}/);
  });

  it("keeps the Bill calendar's columns a readable width, scrolling sideways, with long names wrapping (VS-121)", () => {
    expect(cards).toMatch(/\[data-widget-id="bill_calendar"\] \.cal-grid \{ min-width: 560px; \}/);
    expect(cards).toMatch(/\[data-widget-id="bill_calendar"\] \.cal-item-merchant \{ white-space: normal; overflow-wrap: anywhere; \}/);
    const lines = theme.split(/\r?\n/);
    const band = lines.filter((l) => l.includes('[data-widget-id="budget_plan"]') && l.includes("background"));
    const sizing = lines.filter((l) => l.includes("box-sizing:border-box; min-height:48px") && l.includes('[data-widget-id="budget_plan"] > .card > .card-head'));
    expect([band.length, sizing.length]).toEqual([4, 1]);
    for (const l of [...band, ...sizing]) {
      for (const id of ["recurring_totals", "bill_calendar", "bill_audit", "own_and_owe", "property_valuables"]) expect(l).toContain(`[data-widget-id="${id}"]`);
    }
  });

  it("backs the pinned columns with a solid colour in every style, never the Futuristic gradient", () => {
    expect(cards).not.toContain("--sticky-bg: var(--card-bg");
    const futuristic = readFileSync(new URL("../../../themes/futuristic.css", import.meta.url), "utf8");
    expect(futuristic).toContain(':where([data-palette="futuristic"]) .report-card-scroll { --sticky-bg: var(--surface); }');
    expect(futuristic).toMatch(/--surface: #[0-9a-f]{6};/); // the solid colour that token resolves to
    expect(theme).toContain('[data-theme="dark"] .report-card-scroll { --sticky-bg: #18283b');
    expect(cards).toContain('[data-palette="retro"] .report-card-scroll { --sticky-bg: var(--retro-window); }');
  });

  it("tints and sizes the other Investments cards' heads too (VS-120)", () => {
    const lines = theme.split(/\r?\n/);
    const band = lines.filter((l) => l.includes('[data-widget-id="net_worth_by_member"]') && l.includes("background"));
    const sizing = lines.find((l) => l.includes("box-sizing:border-box; min-height:48px") && l.includes('[data-widget-id="six_months"] > .card > .card-head'))!;
    for (const id of ["portfolio_summary", "portfolio_history", "holdings", "goal_projection", "money_put_in"]) {
      for (const l of band) expect(l).toContain(`[data-widget-id="${id}"]`);
      expect(sizing).toContain(`[data-widget-id="${id}"] > .card > .card-head`);
    }
  });

  it("keeps only the account name pinned on Money put in, so no figure sits under a pinned column (VS-120)", () => {
    const scope = String.raw`\[data-widget-id="money_put_in"\] \.report-card-scroll > table\.ledger`;
    const name = cards.match(new RegExp(scope + String.raw` td:first-child \{([^}]*)\}`))?.[1];
    expect(name).toMatch(/white-space: normal/);
    expect(name).toMatch(/overflow-wrap: anywhere/);
    const last = cards.match(new RegExp(scope + String.raw` :is\(th, td\):last-child \{([^}]*)\}`))?.[1];
    expect(last).toMatch(/position: static/);
  });

  it("keeps a holding's loss red, though its line is sized like a gain line (VS-120)", () => {
    // .account-col is loaded after .report-over-budget and would grey the loss at equal weight.
    expect(cards).toMatch(/^\.holding-rows \.account-col\.report-over-budget \{ color: var\(--negative\); \}/m);
  });

  it("lets a holding's long account name wrap and keeps its amounts whole, dropping them below when narrow (VS-120)", () => {
    const rule = (selector: string) => cards.match(new RegExp(String.raw`^\.holding-rows ${selector}\{([^}]*)\}`, "m"))?.[1];
    expect(rule("li ")).toMatch(/flex-wrap: wrap/);
    expect(rule(String.raw`\.holding-name `)).toMatch(/overflow-wrap: anywhere/);
    expect(rule(String.raw`\.holding-name `)).toMatch(/min-width: 0/);
    expect(rule(String.raw`\.holding-figures `)).toMatch(/white-space: nowrap/);
  });

  it("wraps long unbroken names on the planning cards at their narrowest, on the Dashboard only (VS-121)", () => {
    // Scoped to the card: the Budget page and "Spending so far" share these bars.
    expect(cards).toMatch(/^\[data-widget-id="budget_plan"\] \.category-bars-name \{ overflow-wrap: anywhere; \}/m);
    expect(cards).toMatch(/^\[data-widget-id="upcoming_bills"\] \.suggested-info \.account-name-cell \{ overflow-wrap: anywhere; \}/m);
    // break-word leaves the min-content at the whole word, which widens the body's grid column.
    expect(cards).toMatch(/^\.dashboard-goal-name \{[^}]*overflow-wrap: anywhere;/m);
    expect(cards).toMatch(/^\.dashboard-goal-body \{[^}]*grid-template-columns: minmax\(0, 1fr\);/m);
  });

  it("keeps the Household page's colours and layout on the two household cards, with long names wrapping (VS-121)", () => {
    const lines = theme.split(/\r?\n/);
    const band = lines.filter((l) => l.includes('[data-widget-id="budget_plan"]') && l.includes("background"));
    const sizing = lines.find((l) => l.includes("box-sizing:border-box; min-height:48px") && l.includes('[data-widget-id="budget_plan"] > .card > .card-head'))!;
    for (const l of [...band, sizing]) for (const id of ["household_spending", "household_budget"]) expect(l).toContain(`[data-widget-id="${id}"]`);
    // Every page colour rule for these pieces names its card too, in both themes.
    const rules = (part: RegExp) => lines.filter((l) => part.test(l) && l.includes(".household-view"));
    const budget = rules(/data-budget-by-person|td:nth-child\(3n\+\d\) \.household-person-bar/);
    const spending = rules(/data-month-by-person|\.stacked-rows-(row|track|legend)/);
    const stacked = lines.filter((l) => l.includes(".household-view") && l.trimEnd().endsWith(" .stacked-rows {"));
    expect([budget.length, spending.length, stacked.length]).toEqual([14, 16, 2]);
    for (const l of budget) expect(l).toContain(':is(.household-view,[data-widget-id="household_budget"])');
    for (const l of [...spending, ...stacked]) expect(l).toContain('[data-widget-id="household_spending"]');

    const spend = String.raw`^\[data-widget-id="household_spending"\] `;
    const table = String.raw`^\[data-widget-id="household_budget"\] `;
    const rule = (start: string, selector: string) => cards.match(new RegExp(start + selector + String.raw` \{([^}]*)\}`, "m"))?.[1];
    expect(rule(spend, String.raw`\.stacked-rows-label`)).toMatch(/white-space: normal; overflow-wrap: anywhere;/);
    expect(rule(spend, String.raw`\.stacked-rows-row`)).toMatch(/minmax\(0, 1fr\)/);
    expect(rule(spend, String.raw`\.stacked-rows-legend li`)).toMatch(/min-width: 0; overflow-wrap: anywhere;/);
    expect(rule(spend, String.raw`\.household-spending-notes li`)).toMatch(/overflow-wrap: anywhere/);
    expect(rule(spend, String.raw`\.ledger :is\(th, td\):first-child`)).toMatch(/overflow-wrap: anywhere/);
    expect(rule(table, String.raw`\.household-table-scroll`)).toMatch(/overflow-x: auto/);
    const first = rule(table, String.raw`\.ledger :is\(th, td\):first-child`);
    expect(first).toMatch(/position: sticky; left: 0/);
    expect(first).toMatch(/min-width: 130px/);
    expect(first).toMatch(/overflow-wrap: anywhere/);
    expect(rule(table, String.raw`\.household-person-bar`)).toMatch(/height: 6px/);
  });
});
