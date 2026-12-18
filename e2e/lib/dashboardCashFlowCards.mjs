// VS-119: the seven Cash Flow cards on the Dashboard, in the real app, on the practice household.
//   - added through Add widget (from the seeded layout without them), each has its title, real figures and one "Open full report" link
//   - every figure equals what the Cash Flow page shows, at the saved choices and again after changing the forecast length,
//     the range and the month on the page; Debt payoff also in Full detail, and with a minimum payment missing
//   - a restart keeps the cards, the choices and Full detail
//   - "Open full report" opens Cash Flow on the card's tab with a way back, by mouse and by keyboard
//   - one screenshot of each card (Default, Futuristic, Retro; light and dark; 1280x800 and 800x600), with a check that no
//     amount is split over two lines and no card scrolls sideways
//   - the same check and a screenshot of each card at its smallest Size (Default, light and dark, 1280x800)
//
//
// Three specs import this file, each setting VS440_SHARD, so that each fits the runner's 60-second ceiling:
//   "behaviour" (feature440_…_cards.mjs): everything up to the screenshots
//   "wide" (…_screens.mjs): the 1280x800 screenshots and layout checks
//   "narrow" (…_screens_narrow.mjs): the 800x600 ones, the smallest Sizes and the last-year table's fit
// Each part uses its own throwaway data. Run all three with: node e2e/run-all.mjs --spec=440 --concurrency=1 --keep-screens
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, launchApp, reclaimWindowFocus, waitUntilOrDiagnose, withFocusRetry } from "../harness.mjs";
import { keepScreenshot } from "./keepScreens.mjs";
import { chooseModeUntil } from "./themeMode.mjs";
import { seedMainHousehold } from "./practice-data/index.mjs";
import { makeTempDir } from "./tempDir.mjs";

// id: [card title, name in Add widget, Cash Flow tab its link opens]
const CARDS = {
  six_months: ["Six months at a glance", "Six months at a glance", "by-month"],
  cash_forecast: ["Cash forecast", "Cash forecast", "forecast"],
  income_vs_expenses: ["Income vs. expenses", "Income vs. expenses", "by-month"],
  cashflow_last_year: ["Net cash flow — this year vs. last year", "This year vs. last year", "last-year"],
  top_categories: ["Top categories", "Top categories", "one-month"],
  top_merchants: ["Top merchants", "Top merchants", "one-month"],
  debt_payoff: ["Debt payoff planner", "Debt payoff planner", "debt"],
};
const IDS = Object.keys(CARDS);
const SHARD = globalThis.VS440_SHARD;
assert.ok(["behaviour", "wide", "narrow"].includes(SHARD), `VS440_SHARD should name a part, got ${SHARD}`);
const NEEDS_MINIMUMS = "Add minimum payments to see your debt-free date.";

const dbDir = makeTempDir("vaultspend-cash-flow-cards-");
await seedMainHousehold(dbDir);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature440-");
fs.mkdirSync(shots, { recursive: true });

let app = await launchApp({ dbDir });
const b = () => app.browser;
const card = (id) => `.dashboard-grid > [data-widget-id="${id}"]`;
const nav = async (label) => (await b().$(`.nav-item[aria-label="${label}"]`)).click();
const exists = (selector) => b().execute((s) => Boolean(document.querySelector(s)), selector);
const selected = (id) => b().execute((i) => document.getElementById(i)?.getAttribute("aria-selected") === "true", id);
const until = (condition, timeoutMsg, timeout = 20000, extra) => waitUntilOrDiagnose(b(), condition, { timeout, timeoutMsg, extra });
const invoke = async (command, args = {}) => {
  const result = await b().executeAsync((command, args, done) => {
    window.__TAURI_INTERNALS__.invoke(command, args).then((value) => done({ ok: value }), (e) => done({ error: String(e) }));
  }, command, args);
  assert.equal(result.error, undefined, `${command}: ${result.error}`);
  return result.ok;
};

/** The text of each match, spaces collapsed. */
const texts = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, " ").trim()), selector);
const text = async (selector) => (await texts(selector))[0] ?? null;
/** The cells of each matching table row. */
const tableRows = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((tr) => [...tr.children].map((td) => td.textContent.trim())), selector);
const merchantsIn = (scope) => b().execute((s) => [...document.querySelectorAll(`${s} .progress-track`)].map((t) => t.previousElementSibling.textContent), scope);

// ---- The Dashboard's cards

async function showDashboard() {
  await nav("Dashboard");
  await until(async () => {
    const state = await b().execute((ids) => ids.map((id) => {
      const el = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      return el ? el.textContent : null;
    }), IDS);
    return state.every((t) => t !== null && !/Loading/.test(t));
  }, "all seven Cash Flow cards should be drawn and finished loading", 30000);
}

async function readCards() {
  const c = (id, rest) => `${card(id)} ${rest}`;
  return {
    six_months: {
      labels: await texts(c("six_months", ".stacked-rows-label")),
      totals: await texts(c("six_months", ".stacked-rows-total")),
      rows: await tableRows(c("six_months", "table tbody tr")),
    },
    cash_forecast: {
      horizon: await text(c("cash_forecast", ".card-head .field-hint")),
      lowest: await text(c("cash_forecast", ".forecast-lowest")),
      hint: await text(c("cash_forecast", ".chart-hint")),
      rows: await tableRows(c("cash_forecast", ".chart-fit .sr-only tbody tr")),
    },
    income_vs_expenses: {
      range: await text(c("income_vs_expenses", ".card-head .field-hint")),
      legend: await texts(c("income_vs_expenses", ".chart-legend-item")),
      rows: await tableRows(c("income_vs_expenses", ".chart-fit .sr-only tbody tr")),
    },
    cashflow_last_year: {
      range: await text(c("cashflow_last_year", ".card-head .field-hint")),
      rows: await tableRows(c("cashflow_last_year", ".chart-fit .sr-only tbody tr")),
      written: await tableRows(c("cashflow_last_year", "table.ledger tbody tr")),
    },
    top_categories: {
      month: await text(c("top_categories", ".card-head .account-col")),
      slices: await texts(c("top_categories", ".donut-with-legend .chart-legend-item")),
    },
    top_merchants: {
      month: await text(c("top_merchants", ".card-head .account-col")),
      merchants: await merchantsIn(card("top_merchants")),
    },
  };
}

/** The debt card: balances (first table), the plan's two lines, and in Full detail the per-debt table (second table). */
const readDebtCard = () =>
  b().execute((selector) => {
    const el = document.querySelector(selector);
    const tables = [...el.querySelectorAll("table.ledger")].map((t) => [...t.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map((td) => td.textContent.trim())));
    const lines = [...el.querySelectorAll(".forecast-lowest")].map((p) => p.textContent.replace(/\s+/g, " ").trim());
    return { balances: tables[0] ?? [], full: tables[1] ?? null, lines, hint: el.querySelector(".chart-hint")?.textContent ?? null, message: el.querySelector(".empty-state")?.textContent ?? null };
  }, card("debt_payoff"));

async function checkCards(expected, when) {
  await showDashboard();
  let actual;
  await until(async () => {
    actual = await readCards();
    return JSON.stringify(actual) === JSON.stringify(expected.cards);
  }, `${when}: the cards should settle on the page's figures`, 20000, () => actual).catch((e) => {
    assert.deepEqual(actual, expected.cards, `${when}: ${e.message}`);
  });
  let debt;
  await until(async () => (debt = await readDebtCard()).lines.length === 2, `${when}: the debt card should show its plan`, 20000, () => debt);
  assert.deepEqual(debt.balances, expected.debt.balances, `${when}: the debt card's balances are the planner's included debts`);
  assert.deepEqual(debt.lines, expected.debt.lines, `${when}: the debt card's headline and interest are the planner's`);
  assert.match(debt.hint, /^Avalanche \(highest rate first\), \$200\.00 extra a month, using your saved minimum payments\.$/);
}

// ---- The Cash Flow page

const panel = (tab) => `#cashflow-panel-${tab}`;
async function openTab(tab) {
  await (await b().$(`#cashflow-tab-${tab}`)).click();
  await (await b().$(panel(tab))).waitForDisplayed({ timeout: 10000 });
}
const clickInPanel = (tab, label) =>
  b().execute((s, l) => [...document.querySelectorAll(`${s} .tabs button`)].find((x) => x.textContent.trim() === l).click(), panel(tab), label);

/** What the planner works out, and what the debt card should therefore say. */
async function readPlanner() {
  await openTab("debt");
  await until(() => exists(`${panel("debt")} button[type="submit"]`), "the planner should be there");
  await (await b().$(`${panel("debt")} button[type="submit"]`)).click();
  await until(() => exists(`${panel("debt")} .stats .stat-value`), "the planner should show a plan");
  const planner = await b().execute((s) => {
    const [inputs, results] = [...document.querySelectorAll(`${s} table.ledger`)];
    const rows = (t) => [...t.querySelectorAll("tbody tr")];
    return {
      balances: rows(inputs).filter((tr) => tr.querySelector('input[type="checkbox"]').checked).map((tr) => [tr.children[1].textContent.trim(), tr.children[2].textContent.trim()]),
      stats: [...document.querySelectorAll(`${s} .stats .stat-value`)].map((e) => e.textContent.trim()),
      results: rows(results).map((tr) => [...tr.children].map((td) => td.textContent.trim())),
    };
  }, panel("debt"));
  const [duration, interest] = planner.stats;
  const months = Number(/^(\d+) mo$/.exec(duration)?.[1]);
  assert.ok(months > 0, `the practice household's debts are paid off eventually, got "${duration}"`);
  // The page leaves the year off a date in the current year.
  const dates = planner.results.map(([, date]) => new Date(/\d{4}$/.test(date) ? date : `${date}, ${new Date().getFullYear()}`));
  const last = new Date(Math.max(...dates));
  assert.ok(!Number.isNaN(last.getTime()), `every payoff date reads as a date: ${JSON.stringify(planner.results)}`);
  const headline = `Debt-free in ${months} month${months === 1 ? "" : "s"} (${last.toLocaleDateString("en-US", { month: "long" })} ${last.getFullYear()})`;
  return { balances: planner.balances, results: planner.results, lines: [headline, `Total interest: ${interest}`] };
}

/** Reads every section of the page, after picking `choose` there, and returns what each card should show. */
async function pageFigures({ horizon = "30 days", range = 3, month = null, merchantsBefore = null } = {}) {
  await nav("Cash Flow");
  await until(() => exists("[data-cashflow-six-months] .stacked-rows-label"), "the page's six months should load", 30000);
  const six = {
    labels: await texts("[data-cashflow-six-months] .stacked-rows-label"),
    totals: await texts("[data-cashflow-six-months] .stacked-rows-total"),
    rows: await tableRows("[data-cashflow-six-months] table tbody tr"),
  };

  await openTab("forecast");
  await until(() => exists(`${panel("forecast")} [data-forecast-lowest]`), "the page's forecast should load");
  await clickInPanel("forecast", horizon);
  const forecastRows = () => tableRows(`${panel("forecast")} .chart-fit .sr-only tbody tr`);
  // A 12-month forecast has a point a day; wait for it rather than read the shorter one still on screen.
  await until(async () => {
    const length = (await forecastRows()).length;
    return horizon === "12 months" ? length > 300 : length === 31;
  }, `the page should show the ${horizon} forecast`);
  const forecast = {
    horizon: `Next ${await text(`${panel("forecast")} .tab-btn-active`)}`,
    lowest: await text(`${panel("forecast")} [data-forecast-lowest]`),
    hint: await text(`${panel("forecast")} .chart-hint`),
    rows: await forecastRows(),
  };

  const barRows = (tab) => tableRows(`${panel(tab)} .chart-fit .sr-only tbody tr`);
  await openTab("by-month");
  await clickInPanel("by-month", `${range} months`);
  await until(async () => (await barRows("by-month")).length === range * 2, `the page should show ${range} months`);
  const income = { range: `Last ${range} months`, legend: await texts(`${panel("by-month")} .chart-legend-item`), rows: await barRows("by-month") };

  await openTab("last-year");
  await until(async () => (await barRows("last-year")).length === range * 2, "the page should compare with last year");
  const yoyRows = await barRows("last-year");
  // The card also writes each month's two signed figures out: [month, this year, last year].
  const written = Array.from({ length: range }, (_, i) => [yoyRows[2 * i][0], yoyRows[2 * i][2], yoyRows[2 * i + 1][2]]);
  const yoy = { range: `Last ${range} months`, rows: yoyRows, written };

  await openTab("one-month");
  if (month) {
    await chooseMenuOption(await b().$(`${panel("one-month")} button[aria-label^="Month for top merchants and categories"]`), { label: month.name });
    await until(async () => {
      const now = await merchantsIn(panel("one-month"));
      return now.length > 0 && JSON.stringify(now) !== JSON.stringify(merchantsBefore);
    }, `the page should show ${month.name}'s merchants`);
  }
  await until(async () => (await exists(`${panel("one-month")} .progress-track`)) && (await exists(`${panel("one-month")} .donut-with-legend`)), "the page's month should load");
  const monthTitle = month?.title ?? null;
  const categories = { month: monthTitle, slices: await texts(`${panel("one-month")} .donut-with-legend .chart-legend-item`) };
  const allMerchants = await merchantsIn(panel("one-month"));
  const merchants = { month: monthTitle, merchants: allMerchants.slice(0, 8) };

  const debt = await readPlanner();
  const cards = { six_months: six, cash_forecast: forecast, income_vs_expenses: income, cashflow_last_year: yoy, top_categories: categories, top_merchants: merchants };
  return { cards, debt, allMerchants };
}

// ---- Customize

async function customize() {
  await chooseMenuOption(await b().$(".layout-select-toggle"), { label: "Customize" });
  await until(() => exists(".dashboard-widget-controls"), "Customize should start");
}
async function done() {
  await (await b().$("[data-customize-done]")).click();
  await until(async () => !(await exists(".dashboard-widget-controls")), "Customize should end");
}

/** Sets a debt's saved minimum payment on the planner, the way React hears typing; returns what the box held. */
async function setMinimum(debtName, value) {
  await nav("Cash Flow");
  await (await b().$("#cashflow-tab-debt")).waitForExist({ timeout: 15000 });
  await openTab("debt");
  await until(() => exists(`${panel("debt")} table.ledger tbody tr`), "the planner's debts should be listed");
  const before = await b().execute((s, name, v) => {
    const row = [...document.querySelectorAll(`${s} table.ledger tbody tr`)].find((tr) => tr.children[1]?.textContent.trim() === name);
    const input = row.children[4].querySelector("input");
    const old = input.value;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    return old;
  }, panel("debt"), debtName, value);
  await until(() => b().execute((s, name, v) =>
    [...document.querySelectorAll(`${s} table.ledger tbody tr`)].find((tr) => tr.children[1]?.textContent.trim() === name).children[4].querySelector("input").value === v, panel("debt"), debtName, value),
    `the planner should hold "${value}" for ${debtName}`);
  return before;
}

/** A card's link by mouse, then Back to Dashboard. */
async function openAndReturn(id, open) {
  const tab = CARDS[id][2];
  await showDashboard();
  await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), `${card(id)} .open-full-report`);
  await open(`${card(id)} .open-full-report`);
  await until(() => selected(`cashflow-tab-${tab}`), `"Open full report" on ${id} should open Cash Flow on the ${tab} tab`);
  await until(() => exists("[data-dashboard-return]"), `${id}: Cash Flow should show the way back`);
  await (await b().$("[data-dashboard-return-back]")).click();
  await until(async () => (await exists(".dashboard-grid")) && !(await exists("[data-dashboard-return]")), "Back to Dashboard should show the Dashboard and drop the bar");
}

// ---- Screenshots and layout

async function shootCard(id, name) {
  const el = await b().$(card(id));
  await el.scrollIntoView({ block: "center" });
  await b().pause(150);
  const file = path.join(shots, `440-card-${name}.png`);
  await el.saveScreenshot(file);
  try { keepScreenshot(file); } catch (e) { console.error(`[keep-screens] could not keep ${file}: ${e.message}`); }
}

/** Amounts drawn over more than one line, and cards wider inside than out. */
const layoutProblems = () =>
  b().execute((ids) => {
    const bad = [];
    for (const id of ids) {
      const cardEl = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      const inner = cardEl.querySelector(".card");
      if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`${id}: the card's content is ${inner.scrollWidth}px wide in ${inner.clientWidth}px`);
      const walker = document.createTreeWalker(cardEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement.closest(".sr-only, svg")) continue;
        for (const m of node.textContent.matchAll(/-?\$\d[\d,]*(\.\d+)?[kMBT]?/g)) {
          const range = document.createRange();
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4)));
          if (lines.size > 1) bad.push(`${id}: "${m[0]}" is drawn on ${lines.size} lines`);
        }
      }
    }
    return bad;
  }, IDS);

const chooseMode = async (label) => (await b().$(`//div[contains(@class,'sidebar-controls')]//div[@role='group']/button[normalize-space()='${label}']`)).click();

async function fullDebtDetail() {
  await customize();
  const detail = await b().$(`${card("debt_payoff")} button[aria-label^="Detail of Debt payoff planner"]`);
  await detail.scrollIntoView({ block: "center" });
  await chooseMenuOption(detail, { label: "Full detail" });
  await until(async () => (await readDebtCard()).full !== null, "Full detail should add the per-debt table");
  await done();
}

/** The month before this one, when this year has one. */
function earlierMonth() {
  const today = new Date();
  if (today.getMonth() === 0) return null;
  const earlier = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const name = earlier.toLocaleDateString("en-US", { month: "long" });
  return { name, title: `${name} ${earlier.getFullYear()}` };
}

/** The state the behaviour part leaves behind, set up directly: the seven cards added, a 12-month forecast, six months,
 * last month and Debt payoff in Full detail. */
async function setUpScreens() {
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  const layout = JSON.parse(await invoke("get_profile_ui_state", { key: "dashboard_layout" }));
  const generation = await invoke("get_current_generation");
  await invoke("set_profile_ui_state", { key: "dashboard_layout", value: JSON.stringify([...layout.filter((id) => !IDS.includes(id)), ...IDS]), expectedGeneration: generation });
  await b().refresh();
  await until(() => exists(card("debt_payoff")), "the Dashboard should show the Cash Flow cards", 30000);
  await nav("Cash Flow");
  await until(() => exists("#cashflow-tab-forecast"), "Cash Flow should load", 30000);
  await openTab("forecast");
  await until(() => exists(`${panel("forecast")} [data-forecast-lowest]`), "the page's forecast should load");
  await clickInPanel("forecast", "12 months");
  await openTab("by-month");
  await clickInPanel("by-month", "6 months");
  const month = earlierMonth();
  if (month) {
    await openTab("one-month");
    await chooseMenuOption(await b().$(`${panel("one-month")} button[aria-label^="Month for top merchants and categories"]`), { label: month.name });
  }
  await showDashboard();
  await fullDebtDetail();
  await until(async () => (await text(`${card("cash_forecast")} .card-head .field-hint`)) === "Next 12 months"
    && (await text(`${card("income_vs_expenses")} .card-head .field-hint`)) === "Last 6 months"
    && (!month || (await text(`${card("top_merchants")} .card-head .account-col`)) === month.title)
    && (await readDebtCard()).lines.length === 2, "the cards should follow the choices made on the page");
}

/** The sidebar's hover or focus name would cover part of a card in a narrow window: drop focus and rest the pointer
 * in the page's top right corner, clear of the sidebar and of every chart. */
async function clearSidebarName() {
  const x = await b().execute(() => { document.activeElement?.blur(); return window.innerWidth - 30; });
  await b().action("pointer").move({ x, y: 4 }).perform(true);
}

const failures = [];
try {
  if (SHARD !== "behaviour") await screens();
  else await behaviour();
} finally {
  await app.close();
}

async function behaviour() {
  // 1. Take the seven cards off the seeded layout, then add them the way a person does.
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  const layout = JSON.parse(await invoke("get_profile_ui_state", { key: "dashboard_layout" }));
  const generation = await invoke("get_current_generation");
  await invoke("set_profile_ui_state", { key: "dashboard_layout", value: JSON.stringify(layout.filter((id) => !IDS.includes(id))), expectedGeneration: generation });
  await b().refresh();
  await until(async () => (await exists(".dashboard-grid > [data-widget-id]")) && !(await exists(card("debt_payoff"))), "the Dashboard should show without the Cash Flow cards", 30000);
  await customize();
  await (await b().$("button=+ Add widget")).click();
  await until(() => exists('[role="dialog"] .widget-group-title'), "the Add widget dialog should open");
  for (const [, name] of Object.values(CARDS)) {
    const added = await b().execute((label) => {
      const title = [...document.querySelectorAll('[role="dialog"] .widget-group-title')].find((t) => t.textContent.trim() === "Cash Flow");
      const row = [...(title?.parentElement.querySelectorAll("li") ?? [])].find((li) => li.querySelector(".category-manage-name").textContent === label);
      const button = row?.querySelector("button");
      if (!button || button.disabled) return false;
      button.click();
      return true;
    }, name);
    assert.ok(added, `Add widget lists "${name}" under Cash Flow, ready to add`);
    await until(() => b().execute((label) => [...document.querySelectorAll('[role="dialog"] li')].some((li) => li.querySelector(".category-manage-name")?.textContent === label && li.querySelector("button")?.textContent.trim() === "Added"), name), `"${name}" should show as Added`);
  }
  await b().execute(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === "Done")?.click());
  await until(async () => !(await exists('[role="dialog"]')), "the Add widget dialog should close");
  await done();

  // 2. Every card says something real, before Cash Flow (and so its compare switch) was ever opened.
  await showDashboard();
  for (const id of IDS) {
    const seen = await b().execute((s) => {
      const el = document.querySelector(s);
      return { title: el.querySelector(".reports-section-title")?.textContent.trim(), text: el.textContent, empty: el.querySelector(".empty-state")?.textContent ?? null, links: el.querySelectorAll(".open-full-report").length };
    }, card(id));
    assert.equal(seen.title, CARDS[id][0], `${id}: title`);
    assert.equal(seen.empty, null, `${id}: shows figures, not a message`);
    assert.ok(/\$\d/.test(seen.text), `${id}: shows an amount`);
    assert.ok(!/NaN|undefined|Couldn't load/.test(seen.text), `${id}: no NaN, undefined or load failure in: ${seen.text}`);
    assert.equal(seen.links, 1, `${id}: one "Open full report" link`);
  }

  // 3. The cards equal the page at the saved choices.
  const first = await pageFigures();
  await checkCards(first, "at the saved choices");

  // 4. Debt payoff in Full detail: the planner's per-debt table.
  assert.equal((await readDebtCard()).full, null, "the debt card starts in its summary");
  await fullDebtDetail();
  assert.deepEqual((await readDebtCard()).full, first.debt.results, "Full detail equals the planner's results table");

  // 5. A missing minimum payment: the card asks for it and still lists the balances. Then put it back.
  const debtName = "Car Loan";
  const saved = await setMinimum(debtName, "");
  assert.ok(Number(saved) > 0, `the practice household saves a minimum for ${debtName}, got "${saved}"`);
  await showDashboard();
  await until(async () => (await readDebtCard()).message === NEEDS_MINIMUMS, "the debt card should ask for minimum payments");
  const asking = await readDebtCard();
  assert.deepEqual(asking.balances, first.debt.balances, "it still lists every included debt's balance");
  assert.deepEqual(asking.lines, [], "and shows no plan");
  assert.equal(asking.full, null, "not even in Full detail");
  await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), card("debt_payoff"));
  await shootCard("debt_payoff", "debt_payoff-needs-minimums");
  await setMinimum(debtName, saved);
  await checkCards(first, "with the minimum restored");

  // 6. Change the forecast length, the range and (when this year has an earlier month) the month: the cards follow.
  const month = earlierMonth();
  const changed = await pageFigures({ horizon: "12 months", range: 6, month, merchantsBefore: first.allMerchants });
  assert.notDeepEqual(changed.cards.cash_forecast.rows, first.cards.cash_forecast.rows, "a longer forecast is a different one");
  await checkCards(changed, "after changing the choices on the page");

  // 7. A restart keeps the cards, the choices and Full detail.
  await app.close();
  app = await launchApp({ dbDir });
  await checkCards(changed, "after a restart");
  assert.deepEqual((await readDebtCard()).full, changed.debt.results, "after a restart Debt payoff is still in Full detail");

  // 8. Each card's link opens its tab; one of them from the keyboard.
  for (const id of IDS) await openAndReturn(id, async (link) => (await b().$(link)).click());
  await openAndReturn("debt_payoff", (link) =>
    withFocusRetry(b(), async () => {
      if (await selected("cashflow-tab-debt")) return;
      await reclaimWindowFocus(b());
      await b().execute((s) => document.querySelector(s)?.focus(), link);
      await b().keys("Enter");
      await until(() => selected("cashflow-tab-debt"), "Enter on the link should open the report", 3000);
    }));
}

async function screens() {
  await setUpScreens();
  // 9. Screenshots and layout, with the 12-month forecast and Full detail showing.
  const [size, [w, h]] = SHARD === "wide" ? ["wide", [1280, 800]] : ["narrow", [800, 600]];
  for (const [style, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of [["Light", "light"], ["Dark", "dark"]]) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await b().setWindowSize(w, h);
      await showDashboard();
      await clearSidebarName();
      await b().pause(300);
      const combo = `${style.toLowerCase()}-${theme}-${size}`;
      for (const line of await layoutProblems()) failures.push(`${combo}: ${line}`);
      for (const id of IDS) await shootCard(id, `${combo}-${id}`);
    }
  }

  if (SHARD !== "narrow") return;
  // 10. Each card at its smallest Size, still with the 12-month forecast and Full detail. Both wider passes
  // above draw a card at its default width or across the whole grid, never this narrow.
  const smallest = (id) => (["six_months", "cash_forecast", "debt_payoff"].includes(id) ? 6 : 4);
  await b().setWindowSize(1280, 800);
  await chooseStyle(b(), "Default", "transparent");
  await showDashboard();
  await customize();
  for (const id of IDS) {
    const size = await b().$(`${card(id)} button[aria-label^="Size of "]`);
    await size.scrollIntoView({ block: "center" });
    await chooseMenuOption(size, { value: String(smallest(id)) });
    await until(() => exists(`${card(id)}[data-card-width="${smallest(id)}"]`), `${id} should take ${smallest(id)} of 12`);
  }
  await done();
  await showDashboard();
  assert.equal(await text(`${card("cash_forecast")} .card-head .field-hint`), "Next 12 months", "the narrow forecast is the 12-month one");
  assert.notEqual((await readDebtCard()).full, null, "the narrow debt card is in Full detail");
  // A window under 1180px would draw every card full width whatever its Size.
  for (const id of IDS) {
    const share = await b().execute((s) => {
      const el = document.querySelector(s);
      return el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width;
    }, card(id));
    assert.ok(share < smallest(id) / 12 + 0.05, `${id}: should be ${smallest(id)} of 12 wide, got ${share.toFixed(2)} of the grid`);
  }
  for (const [mode, theme] of [["Light", "light"], ["Dark", "dark"]]) {
    await chooseModeUntil(b(), chooseMode, mode, theme);
    await showDashboard();
    await clearSidebarName();
    await b().pause(300);
    for (const line of await layoutProblems()) failures.push(`default-${theme}-min: ${line}`);
    for (const id of IDS) await shootCard(id, `default-${theme}-min-${id}`);
  }
  // Last year's figures are in view without scrolling, in every style.
  for (const [style, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await chooseStyle(b(), style, palette);
    await showDashboard();
    await b().pause(300);
    const [wide, room] = await b().execute((s) => {
      const region = document.querySelector(s);
      return [region.scrollWidth, region.clientWidth];
    }, `${card("cashflow_last_year")} .report-card-scroll`);
    assert.ok(wide <= room, `${style}: the last-year table is ${wide}px wide in ${room}px at one third width`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} layout problem(s) in the Cash Flow cards:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(SHARD === "behaviour"
  ? "FEATURE 440 PASSED (behaviour): the seven Cash Flow cards add from Add widget, equal the Cash Flow page before and after changing its choices and after a restart, ask for a missing minimum payment and open their tabs."
  : `FEATURE 440 PASSED (${SHARD} screens): the seven Cash Flow cards lay out cleanly in three styles, light and dark, ${SHARD === "wide" ? "at 1280x800" : "at 800x600 and at each card's smallest Size"}. Screenshots: ${shots}`);
