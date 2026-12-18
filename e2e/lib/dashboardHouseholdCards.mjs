// VS-121 slice C: the two Household cards on the Dashboard, in the real app.
// New cards: Spending by person, this month (household_spending), Budget by person (household_budget, Wide). Both show
// this month whatever month the Household page was left on. New Pin to Dashboard buttons on the Household page (two).
//
// Nine specs import this file, each setting VS444_SHARD, so that each fits the runner's 60-second ceiling:
//   "cards" (feature444_dashboard_household_cards.mjs): added through Add widget, figures equal to the Household page and
//     to the hand-worked ones, sizes, kept over a restart
//   "pins" (…_pins.mjs): each Pin to Dashboard button puts its card on the Dashboard, in a wide window and a narrow one
//   "links" (…_links.mjs): changing the page's month leaves the cards alone; Open full report opens this month even when
//     the page was left on a past month; Back to Dashboard returns
//   "privacy" (…_privacy.mjs): with Hide amounts on no card shows a figure, nor the Details popover
//   "wide", "narrow", "min" (…_screens*.mjs): each card at 1280x800, at 800x600 and at its narrowest Size, three styles,
//     light and dark, with five people with long names
//   "pinswide", "pinsnarrow" (…_screens_pins*.mjs): the pin buttons on the Household page
// Each part uses its own throwaway data. Run all with: node e2e/run-all.mjs --spec=444 --concurrency=1 --keep-screens
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, dismissStatusMessages, launchApp, waitUntilOrDiagnose } from "../harness.mjs";
import { keepScreenshot } from "./keepScreens.mjs";
import { chooseModeUntil } from "./themeMode.mjs";
import { seedFixture } from "./seed.mjs";
import { makeTempDir } from "./tempDir.mjs";

// id: [name in Add widget, its Add widget group, default Size, narrowest Size, another Size]
const CARDS = {
  household_spending: ["Spending by person, this month", "Household", 6, 4, 8],
  household_budget: ["Budget by person", "Household", 8, 6, 12],
};
const IDS = Object.keys(CARDS);
const SHARD = globalThis.VS444_SHARD;
const SHARDS = ["cards", "pins", "links", "privacy", "wide", "narrow", "min", "pinswide", "pinsnarrow"];
assert.ok(SHARDS.includes(SHARD), `VS444_SHARD should name a part, got ${SHARD}`);

// Five people with long names (the second has no break in it at all), the first of them with a hyphen, and Shared.
const A = "Alexandria Montgomery-Wellington";
const B = "Maximilianalexanderwolfgangschmidtbauer";
const C = "Bartholomew Featherstonehaugh";
const D = "Guinevere Abernathy-Pennington";
const E = "Cornelius Vandermeulen-Oosterhuis"; // current member with no spending this month: still a column, shows $0.00
const PEOPLE = [A, B, C, D, E, "Shared"];
const LONG_CATEGORY = "Veterinaryandpetcareandgroomingexpenses";
const BANK_UNBROKEN = "AMZNMKTPLACEAMZNCOMBILLWA1234567890";

// The figures, worked out by hand from the rows below, so that a mistake shared by a card and the page still fails.
// This month: A earned 3,000 and spent Rent 1,650 + Groceries 250; B Groceries 90 + Dining Out 45; C the long category
// 120; D Groceries 75; Shared Subscriptions 60. Last month E spent Groceries 60 (not this month's), so E is $0.00 here.
const SPENDING = { [A]: "$1,900.00", [B]: "$135.00", [C]: "$120.00", [D]: "$75.00", [E]: "$0.00", Shared: "$60.00" };
const INCOME = { [A]: "$3,000.00", [B]: "$0.00", [C]: "$0.00", [D]: "$0.00", [E]: "$0.00", Shared: "$0.00" };
// category: [planned, each person's share, in PEOPLE order]
const BUDGET = {
  Groceries: ["$400.00", ["$250.00", "$90.00", "$0.00", "$75.00", "$0.00", "$0.00"]],
  Rent: ["$1,650.00", ["$1,650.00", "$0.00", "$0.00", "$0.00", "$0.00", "$0.00"]],
  "Dining Out": ["$100.00", ["$0.00", "$45.00", "$0.00", "$0.00", "$0.00", "$0.00"]],
  Subscriptions: ["$150.00", ["$0.00", "$0.00", "$0.00", "$0.00", "$0.00", "$60.00"]],
  [LONG_CATEGORY]: ["$200.00", ["$0.00", "$0.00", "$120.00", "$0.00", "$0.00", "$0.00"]],
};

const dbDir = await seedFixture(`
import datetime
today = datetime.date.today()
first = today.replace(day=1)
last_first = (first - datetime.timedelta(days=1)).replace(day=1)
cur.execute("INSERT INTO accounts(name,account_type,starting_balance) VALUES('F Checking','checking','9000.00')")
acct = cur.lastrowid
ids = {}
for name in (${JSON.stringify([A, B, C, D, E])}):
    cur.execute("INSERT INTO family_members(name) VALUES(?)", (name,))
    ids[name] = cur.lastrowid
n = 0
def add(day, description, amount, category, member):
    global n
    n += 1
    cur.execute("INSERT OR IGNORE INTO categories(name) VALUES(?)", (category,))
    cur.execute("INSERT INTO transactions(account_id,date,description,amount,category,category_source,member_id,fingerprint) VALUES(?,?,?,?,?,'user',?,?)", (acct, day.isoformat(), description, amount, category, member, f"f-{n}"))
a = ids[${JSON.stringify(A)}]; b = ids[${JSON.stringify(B)}]; c = ids[${JSON.stringify(C)}]; d = ids[${JSON.stringify(D)}]; e = ids[${JSON.stringify(E)}]
add(first, 'F Pay', '3000.00', 'Salary', a)
add(first, 'F Rent', '-1650.00', 'Rent', a)
add(first, 'F Grocer', '-250.00', 'Groceries', a)
add(first, '${BANK_UNBROKEN}', '-90.00', 'Groceries', b)
add(first, 'F Dinner', '-45.00', 'Dining Out', b)
add(first, 'F Vet', '-120.00', '${LONG_CATEGORY}', c)
add(first, 'F Market', '-75.00', 'Groceries', d)
add(first, 'F Fuel', '-60.00', 'Subscriptions', None)
add(last_first, 'F Last month', '-60.00', 'Groceries', e)
for month in (first, last_first):
    period = month.strftime('%Y-%m')
    for category, amount, group in [('Groceries', '400.00', 'flexible'), ('Rent', '1650.00', 'fixed'), ('Salary', '3000.00', 'income'),
                                    ('Dining Out', '100.00', 'flexible'), ('Subscriptions', '150.00', 'flexible'), ('${LONG_CATEGORY}', '200.00', 'flexible')]:
        cur.execute("INSERT INTO budgets(category,period,monthly_amount,budget_group) VALUES(?,?,?,?)", (category, period, amount, group))
`);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature444-");
fs.mkdirSync(shots, { recursive: true });

let app = await launchApp({ dbDir });
const b = () => app.browser;
const card = (id) => `.dashboard-grid > [data-widget-id="${id}"]`;
const nav = async (label) => (await b().$(`.nav-item[aria-label="${label}"]`)).click();
const exists = (selector) => b().execute((s) => Boolean(document.querySelector(s)), selector);
const until = (condition, timeoutMsg, timeout = 20000, extra) => waitUntilOrDiagnose(b(), condition, { timeout, timeoutMsg, extra });
const invoke = async (command, args = {}) => {
  const result = await b().executeAsync((command, args, done) => {
    window.__TAURI_INTERNALS__.invoke(command, args).then((value) => done({ ok: value }), (e) => done({ error: String(e) }));
  }, command, args);
  assert.equal(result.error, undefined, `${command}: ${result.error}`);
  return result.ok;
};
const setUiState = async (key, value) => {
  const generation = await invoke("get_current_generation");
  await invoke("set_profile_ui_state", { key, value: JSON.stringify(value), expectedGeneration: generation });
};
const uiState = async (key) => JSON.parse(await invoke("get_profile_ui_state", { key }));
const savedLayout = async () => (await uiState("dashboard_layout")) ?? [];
/** The text of each match, spaces collapsed. */
const texts = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, " ").trim()), selector);
const text = async (selector) => (await texts(selector))[0] ?? null;
const click = async (selector) => {
  await b().execute((s) => document.querySelector(s)?.scrollIntoView({ block: "center" }), selector);
  await (await b().$(selector)).click();
};
const count = (selector) => b().execute((s) => document.querySelectorAll(s).length, selector);
/** This month's name as the app words it (back = 1 for the month before). */
const monthLabel = (back = 0) => b().execute((back) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - back, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}, back);

// ---- The Dashboard

/** Waits until every card named is drawn with something from the data in it. */
async function showDashboard(ids = IDS) {
  await nav("Dashboard");
  await until(async () => {
    const state = await b().execute((list) => list.map((id) => document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`)?.textContent ?? null), ids);
    return state.every((t) => t !== null && /\$|••••/.test(t) && !/Loading/.test(t));
  }, `the Dashboard should draw ${ids.join(", ")}`, 30000);
}

/** Saves a layout (and card settings) as the app would have, and reloads onto it. */
async function useLayout(ids) {
  await nav("Dashboard"); // a style or mode change leaves the app on Settings
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  await setUiState("dashboard_layout", ids);
  const settings = (await uiState("dashboard_card_settings")) ?? { version: 2, cards: {} };
  for (const id of IDS) delete settings.cards[id];
  await setUiState("dashboard_card_settings", settings);
  await b().refresh();
  await until(() => exists(`.dashboard-grid > [data-widget-id="${ids[0]}"]`), "the saved layout should show", 30000);
}

async function customize() {
  await chooseMenuOption(await b().$(".layout-select-toggle"), { label: "Customize" });
  await until(() => exists(".dashboard-widget-controls"), "Customize should start");
}
async function done() {
  await (await b().$("[data-customize-done]")).click();
  await until(async () => !(await exists(".dashboard-widget-controls")), "Customize should end");
}
async function setSize(id, size) {
  const menu = await b().$(`${card(id)} button[aria-label^="Size of "]`);
  await menu.scrollIntoView({ block: "center" });
  await chooseMenuOption(menu, { value: String(size) });
  await until(() => exists(`${card(id)}[data-card-width="${size}"]`), `${id} should take ${size} of 12`);
}

// ---- The figures, read the same way from a card and from the page

/** The people's bars, notes, income and spending table and budget table inside `scope` (a card, or the page). */
const readFigures = (scope) => b().execute((scope) => {
  const root = document.querySelector(scope);
  const rows = (selector) => [...root.querySelectorAll(selector)].map((tr) => [...tr.cells].map((c) => c.textContent.replace(/\s+/g, " ").trim()));
  return {
    bars: [...root.querySelectorAll(".stacked-rows-row")].map((r) => [r.querySelector(".stacked-rows-label").textContent.trim(), r.querySelector(".stacked-rows-total").textContent.trim()]),
    notes: [...root.querySelectorAll("[data-spending-note]")].map((e) => e.textContent.replace(/\s+/g, " ").trim()),
    month: rows("[data-month-by-person] tbody tr"),
    budgetHead: [...root.querySelectorAll("[data-budget-by-person] thead th")].map((th) => th.textContent.trim()),
    budget: rows("[data-budget-by-person] tbody tr"),
  };
}, scope);

/** The page's figures, once its budget has loaded. */
async function readPage() {
  await nav("Household");
  await until(async () => (await count(".household-view [data-budget-by-person] tbody tr")) > 0 && (await count(".household-view .stacked-rows-row")) > 0, "the Household page should show its figures", 30000);
  return readFigures(".household-view");
}

function checkHandWorked(figures, where) {
  assert.deepEqual(Object.fromEntries(figures.bars), SPENDING, `${where}: each person's spending`);
  const month = Object.fromEntries(figures.month.map(([name, income, spending]) => [name, [income, spending]]));
  assert.deepEqual(Object.keys(month).sort(), [...PEOPLE].sort(), `${where}: the income and spending table lists every person and Shared`);
  for (const name of PEOPLE) assert.deepEqual(month[name], [INCOME[name], SPENDING[name]], `${where}: ${name}'s income and spending`);
  assert.deepEqual(figures.budgetHead.slice(0, 2), ["Category", "Planned"], `${where}: Budget by person's first columns`);
  assert.deepEqual([...figures.budgetHead.slice(2)].sort(), [...PEOPLE].sort(), `${where}: Budget by person has a column for every person and Shared`);
  assert.deepEqual(figures.budget.map((r) => r[0]).sort(), Object.keys(BUDGET).sort(), `${where}: Budget by person lists spending categories only, no Income`);
  for (const row of figures.budget) {
    const [planned, shares] = BUDGET[row[0]];
    assert.equal(row[1], planned, `${where}: ${row[0]} planned`);
    PEOPLE.forEach((name, i) => assert.equal(row[2 + figures.budgetHead.slice(2).indexOf(name)], shares[i], `${where}: ${row[0]}, ${name}`));
  }
  assert.ok(figures.notes.length >= 1, `${where}: a biggest one-off cost is named`);
}

// ---- Cards: added, the page's figures, sizes, kept over a restart

async function cardsPart() {
  await useLayout(["stat_net_worth"]);
  await customize();
  await (await b().$("button=+ Add widget")).click();
  await until(() => exists('[role="dialog"] .widget-group-title'), "the Add widget dialog should open");
  for (const [name, group] of Object.values(CARDS)) {
    const added = await b().execute((label, groupName) => {
      const title = [...document.querySelectorAll('[role="dialog"] .widget-group-title')].find((t) => t.textContent.trim() === groupName);
      const row = [...(title?.parentElement.querySelectorAll("li") ?? [])].find((li) => li.querySelector(".category-manage-name").textContent === label);
      const button = row?.querySelector("button");
      if (!button || button.disabled) return false;
      button.click();
      return true;
    }, name, group);
    assert.ok(added, `Add widget lists "${name}" under ${group}, ready to add`);
    await until(() => b().execute((label) => [...document.querySelectorAll('[role="dialog"] li')].some((li) => li.querySelector(".category-manage-name")?.textContent === label && li.querySelector("button")?.textContent.trim() === "Added"), name), `"${name}" should show as Added`);
  }
  await b().execute(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === "Done")?.click());
  await until(async () => !(await exists('[role="dialog"]')), "the Add widget dialog should close");
  await done();

  await showDashboard();
  const month = await monthLabel();
  assert.equal(await text(`${card("household_spending")} .reports-section-title`), "Spending by person");
  assert.equal(await text(`${card("household_budget")} .reports-section-title`), `Budget by person, ${month}`);
  for (const id of IDS) {
    assert.equal(await count(`${card(id)} .open-full-report`), 1, `${id}: one "Open full report" link`);
    assert.equal(await count(`${card(id)} .empty-state`), 0, `${id}: shows figures, not a message`);
    assert.equal(await count(`${card(id)} button[aria-label^="Detail of "]`), 0, `${id}: no detail choice`);
    assert.ok(await exists(`${card(id)}[data-card-width="${CARDS[id][2]}"]`), `${id}: default Size`);
    assert.ok(!/NaN|undefined|Couldn't load/.test(await text(card(id))), `${id}: no NaN, undefined or load failure`);
  }
  assert.ok((await text(`${card("household_spending")} .modal-message-secondary`)).startsWith(`${month},`), "the spending card names this month");

  const spending = await readFigures(card("household_spending"));
  const budget = await readFigures(card("household_budget"));
  checkHandWorked({ ...spending, budgetHead: budget.budgetHead, budget: budget.budget }, "the cards");

  const page = await readPage();
  checkHandWorked(page, "the Household page");
  assert.deepEqual({ bars: spending.bars, notes: spending.notes, month: spending.month }, { bars: page.bars, notes: page.notes, month: page.month }, "the spending card equals the Household page");
  assert.deepEqual({ head: budget.budgetHead, rows: budget.budget }, { head: page.budgetHead, rows: page.budget }, "Budget by person equals the Household page");

  await showDashboard();
  await customize();
  for (const id of IDS) await setSize(id, CARDS[id][4]);
  await done();
  await app.close();
  app = await launchApp({ dbDir });
  await showDashboard();
  for (const id of IDS) await until(() => exists(`${card(id)}[data-card-width="${CARDS[id][4]}"]`), `after a restart ${id} should still be ${CARDS[id][4]} of 12`);
  assert.deepEqual((await readFigures(card("household_budget"))).budget, budget.budget, "after a restart");
}

// ---- The Pin to Dashboard buttons

const pinRow = (id) => `[data-pin-row="${id}"]`;

/** Opens the Household page and waits for the pin; Budget by person's only comes once the budget has loaded. */
async function openPinPage(id) {
  await nav("Household");
  await until(() => exists(pinRow(id)), `Household should show the ${id} pin`, 30000);
}

async function pin(id) {
  await openPinPage(id);
  await dismissStatusMessages(b()); // the previous pin's message may sit over the button
  await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), pinRow(id));
  const button = await (await b().$(pinRow(id))).$("button=Pin to Dashboard");
  await button.waitForExist({ timeout: 5000, timeoutMsg: `Household: ${id} should offer "Pin to Dashboard"` });
  await button.click();
  await until(async () => (await savedLayout()).includes(id), `${id} should be saved in the layout`, 10000, savedLayout);
}

const pinned = async (id) => (await text(`${pinRow(id)} .pin-widget-pinned`))?.includes("Pinned ✓");

async function pinsPart() {
  for (const [w, h] of [[1280, 800], [800, 600]]) {
    await b().setWindowSize(1280, 800);
    await useLayout(["stat_net_worth"]);
    await b().setWindowSize(w, h);
    for (const id of IDS) {
      await pin(id);
      await until(() => pinned(id), `${id}: the button should read "Pinned" (${w}px window)`);
    }
    await b().setWindowSize(1280, 800);
    await showDashboard();
    assert.deepEqual(await savedLayout(), ["stat_net_worth", ...IDS], `each card was added once, in the order pinned (${w}px window)`);
  }
}

// ---- Month changes, and Open full report

const barShown = () => exists("[data-dashboard-return]");
const pageMonth = async () => ((await text(".household-view .view-sub")) ?? "").replace(/, by family member\.$/, "");
const budgetLoaded = async () => (await count(".household-view [data-budget-by-person] tbody tr")) > 0;
const pageBars = async () => (await readFigures(".household-view")).bars;

async function linksPart() {
  await useLayout(IDS);
  await showDashboard();
  const month = await monthLabel();
  const past = await monthLabel(1);
  const both = IDS.map(card).join(", ");
  const before = await texts(both);

  // Changing the page's month does not change the cards.
  await nav("Household");
  await until(async () => (await pageMonth()) === month, "the Household page should open on this month", 10000, pageMonth);
  await click('.household-view button[aria-label="Previous month"]');
  await until(async () => (await pageMonth()) === past, `the Household page should move to ${past}`, 10000, pageMonth);
  await until(async () => (await budgetLoaded()) && (await pageBars()).some(([name, total]) => name === E && total === "$60.00"), "the page should show last month's figures", 20000, pageBars);
  await showDashboard();
  assert.deepEqual(await texts(both), before, "the cards still show this month");
  assert.equal(await text(`${card("household_budget")} .reports-section-title`), `Budget by person, ${month}`);

  // The page is left on last month: Open full report still opens this month, and Back returns.
  for (const id of IDS) {
    await nav("Household");
    await until(async () => (await pageMonth()) === past, "the Household page should still be on the past month", 10000, pageMonth);
    await showDashboard();
    await click(`${card(id)} .open-full-report`);
    await until(async () => (await barShown()) && (await text("h1.view-title")) === "Household" && (await pageMonth()) === month, `${id}: Household should open on ${month} with the way back`, 20000, pageMonth);
    await until(async () => (await budgetLoaded()) && (await pageBars()).some(([name, total]) => name === E && total === "$0.00"), `${id}: this month's figures should load`, 20000, pageBars);
    await click("[data-dashboard-return-back]");
    await until(async () => (await exists(".dashboard-grid")) && !(await barShown()), "Back to Dashboard should show the Dashboard and drop the bar");
    await nav("Household");
    await until(async () => (await text("h1.view-title")) === "Household", "the sidebar should open Household");
    assert.equal(await barShown(), false, "no way back from the sidebar");
    await click('.household-view button[aria-label="Previous month"]'); // leave it on the past month for the next card
  }
}

// ---- Hide amounts

async function privacyPart() {
  await useLayout(IDS);
  await showDashboard();
  await click("[data-privacy-toggle]");
  await until(() => exists('html[data-privacy="on"]'), "Hide amounts should turn on");
  const leaks = () => b().execute((list) => list.flatMap((id) => {
    const el = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
    const found = [];
    // The whole card's text, so an amount split over two text pieces is caught too.
    for (const m of el.textContent.matchAll(/.{0,20}\$\s?\d.{0,10}/g)) found.push(`${id} shows "${m[0]}"`);
    // The mask leaves attributes alone, so no amount may be in one.
    for (const node of el.querySelectorAll("[title], [aria-label]")) {
      for (const value of [node.getAttribute("title"), node.getAttribute("aria-label")]) {
        if (value && /\$\s?\d/.test(value)) found.push(`${id} has an amount in an attribute: "${value}"`);
      }
    }
    return found;
  }), IDS);
  await until(async () => (await leaks()).length === 0, "no card should show a figure while amounts are hidden", 10000, leaks);
  for (const id of IDS) await until(async () => (await text(card(id))).includes("••••"), `${id}: the mask should be on the card`, 10000);
  await b().saveScreenshot(path.join(shots, "444-hidden-dashboard.png"));

  // The Details popover on the spending card: Show values, then Details on a row.
  await click(`${card("household_spending")} .chart-values-toggle`);
  await until(() => exists(`${card("household_spending")} .chart-values-detail`), "Show values should offer Details");
  await until(async () => (await leaks()).length === 0, "the values table should show no figure while amounts are hidden", 10000, leaks);
  await click(`${card("household_spending")} .chart-values-detail`);
  await until(() => exists(".chart-details"), "Details should open its popover");
  const popover = await text(".chart-details");
  assert.ok(popover && !/\$\s?\d/.test(popover), `the Details popover shows no figure while amounts are hidden, got "${popover}"`);
  assert.ok(popover.includes("••••"), "the Details popover is masked, not empty");
  await b().saveScreenshot(path.join(shots, "444-hidden-details.png"));
  await click(".chart-details-close");
  await click("[data-privacy-toggle]");
}

// ---- Screenshots and layout

const failures = [];
const STYLES = [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]];
const MODES = [["Light", "light"], ["Dark", "dark"]];
const chooseMode = async (label) => (await b().$(`//div[contains(@class,'sidebar-controls')]//div[@role='group']/button[normalize-space()='${label}']`)).click();

/** The sidebar's hover or focus name would cover part of a card in a narrow window. */
async function clearSidebarName() {
  const x = await b().execute(() => { document.activeElement?.blur(); return window.innerWidth - 30; });
  await b().action("pointer").move({ x, y: 4 }).perform(true);
}

async function shoot(selector, name) {
  const el = await b().$(selector);
  await el.scrollIntoView({ block: "center" });
  await b().pause(150);
  const file = path.join(shots, `444-card-${name}.png`);
  await el.saveScreenshot(file);
  try { keepScreenshot(file); } catch (e) { console.error(`[keep-screens] could not keep ${file}: ${e.message}`); }
}

/** Budget by person's table scrolled to its right-hand end, or back. */
const scrollBudget = (toEnd) => b().execute((toEnd) => {
  const region = document.querySelector('.dashboard-grid > [data-widget-id="household_budget"] .household-table-scroll');
  region.scrollLeft = toEnd ? region.scrollWidth : 0;
}, toEnd);

/** Split amounts, cards wider inside than out, text outside its card or clipped, names over bars or amounts, and Budget by
 * person: it must scroll sideways with five people, and its category names must stay whole when scrolled. */
const layoutProblems = () =>
  b().execute((ids) => {
    const bad = [];
    const rectsOf = (node, start = 0, end = node.textContent.length) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    const boxOf = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); };
    const touch = (a, c) => a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
    for (const id of ids) {
      const cardEl = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      const inner = cardEl.querySelector(".card");
      if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`${id}: the card's content is ${inner.scrollWidth}px wide in ${inner.clientWidth}px`);
      const box = inner.getBoundingClientRect();
      const walker = document.createTreeWalker(cardEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent.trim() || node.parentElement.closest(".sr-only, svg")) continue;
        for (const m of node.textContent.matchAll(/-?\$\d[\d,]*(\.\d+)?[kMBT]?/g)) {
          const lines = new Set(rectsOf(node, m.index, m.index + m[0].length).map((r) => Math.round(r.top / 4)));
          if (lines.size > 1) bad.push(`${id}: "${m[0]}" is drawn on ${lines.size} lines`);
        }
        // An ordinary word in a category name is never split across lines; only a very long one may be.
        if (id === "household_budget" && node.parentElement.closest("td:first-child")) {
          for (const m of node.textContent.matchAll(/\S+/g)) {
            if (m[0].length > 14) continue;
            if (new Set(rectsOf(node, m.index, m.index + m[0].length).map((r) => Math.round(r.top / 4))).size > 1) bad.push(`${id}: the word "${m[0]}" is split across lines`);
          }
        }
        // Inside a scrolling table, text beyond the edge is meant to be reached by scrolling.
        if (node.parentElement.closest(".household-table-scroll")) continue;
        if (rectsOf(node).some((r) => r.left < box.left - 1 || r.right > box.right + 1)) bad.push(`${id}: "${node.textContent.trim().slice(0, 40)}" runs outside its card`);
      }
      for (const el of cardEl.querySelectorAll("*")) {
        if (el.closest(".sr-only, svg") || !el.textContent.trim() || el.clientWidth === 0 || el.matches("table")) continue;
        if (["hidden", "clip"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) bad.push(`${id}: "${el.textContent.trim().slice(0, 40)}" is clipped`);
      }
      if (id === "household_spending") {
        for (const row of cardEl.querySelectorAll(".stacked-rows-row")) {
          const label = boxOf(row.querySelector(".stacked-rows-label")), total = boxOf(row.querySelector(".stacked-rows-total")), track = row.querySelector(".stacked-rows-track").getBoundingClientRect();
          const name = row.querySelector(".stacked-rows-label").textContent.slice(0, 40);
          if (touch(label, track)) bad.push(`${id}: "${name}" is over its bar`);
          if (touch(total, track)) bad.push(`${id}: the total of "${name}" is over its bar`);
          if (touch(label, total)) bad.push(`${id}: "${name}" is over its total`);
          if (track.width < 40) bad.push(`${id}: the bar of "${name}" is only ${Math.round(track.width)}px wide`);
        }
        for (const tr of cardEl.querySelectorAll("[data-month-by-person] tbody tr")) {
          const name = boxOf(tr.cells[0]);
          for (const cell of [...tr.cells].slice(1)) if (touch(name, boxOf(cell))) bad.push(`${id}: "${tr.cells[0].textContent.slice(0, 40)}" runs into an amount`);
        }
      } else {
        const region = cardEl.querySelector(".household-table-scroll");
        if (!region) { bad.push(`${id}: no table`); continue; }
        if (region.scrollWidth <= region.clientWidth + 1) bad.push(`${id}: eight columns should scroll sideways but fit (${region.scrollWidth}px in ${region.clientWidth}px)`);
        region.scrollLeft = region.scrollWidth;
        const area = region.getBoundingClientRect();
        for (const cell of region.querySelectorAll("tr > :first-child")) {
          const shown = boxOf(cell.querySelector(".cell-with-icon") ?? cell);
          const name = cell.textContent.trim().slice(0, 40);
          if (shown.left < area.left - 1 || shown.right > area.right + 1) bad.push(`${id}: "${name}" is scrolled out of view`);
          if (cell.getBoundingClientRect().width < 100) bad.push(`${id}: the category column is only ${Math.round(cell.getBoundingClientRect().width)}px wide`);
          if (cell.scrollWidth > cell.clientWidth + 1) bad.push(`${id}: "${name}" is clipped in its cell`);
        }
        region.scrollLeft = 0;
        for (const th of region.querySelectorAll("thead th")) if (th.scrollWidth > th.clientWidth + 1) bad.push(`${id}: the heading "${th.textContent.slice(0, 40)}" is clipped`);
      }
    }
    return bad;
  }, IDS);

async function inspect(combo) {
  await showDashboard();
  await dismissStatusMessages(b());
  await clearSidebarName();
  await b().pause(300);
  for (const line of await layoutProblems()) failures.push(`${combo}: ${line}`);
  for (const id of IDS) await shoot(card(id), `${combo}-${id}`);
  await scrollBudget(true);
  await shoot(card("household_budget"), `${combo}-household_budget-scrolled`);
  await scrollBudget(false);
}

async function screensSetUp() {
  await useLayout(IDS);
  await showDashboard();
  const figures = await readFigures(card("household_budget"));
  assert.equal(figures.budgetHead.length, 8, "Budget by person has Category, Planned, five people and Shared");
  assert.equal(await count(`${card("household_spending")} .stacked-rows-row`), 6, "Spending by person has five people and Shared");
}

async function windowSizes(size, [w, h]) {
  await screensSetUp();
  for (const [style, palette] of STYLES) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await b().setWindowSize(w, h);
      await inspect(`${style.toLowerCase()}-${theme}-${size}`);
    }
  }
}

async function narrowestSizes() {
  await screensSetUp();
  await b().setWindowSize(1280, 800);
  await chooseStyle(b(), "Default", "transparent");
  await showDashboard();
  await customize();
  for (const id of IDS) await setSize(id, CARDS[id][3]);
  await done();
  await showDashboard();
  // A window under 1180px would draw every card full width whatever its Size.
  for (const id of IDS) {
    const share = await b().execute((s) => {
      const el = document.querySelector(s);
      return el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width;
    }, card(id));
    assert.ok(share < CARDS[id][3] / 12 + 0.05, `${id}: should be ${CARDS[id][3]} of 12 wide, got ${share.toFixed(2)} of the grid`);
  }
  for (const [style, palette] of STYLES) {
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await inspect(`${style.toLowerCase()}-${theme}-min`);
    }
  }
}

/** Each pin button, not yet pinned, in three styles, light and dark. The whole window is kept, so that how the button
 * sits at the foot of its section shows. */
async function pinScreens(size, [w, h]) {
  await b().setWindowSize(1280, 800);
  await useLayout(["stat_net_worth"]);
  for (const [style, palette] of STYLES) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await b().setWindowSize(w, h);
      const combo = `${style.toLowerCase()}-${theme}-${size}`;
      for (const id of IDS) {
        await clearSidebarName();
        await openPinPage(id);
        await clearSidebarName();
        const problem = await b().execute((s) => {
          const row = document.querySelector(s);
          row.scrollIntoView({ block: "center" });
          const button = row.querySelector("button");
          if (!button) return "no button";
          const r = button.getBoundingClientRect();
          if (r.left < 0 || r.right > window.innerWidth || r.top < 0 || r.bottom > window.innerHeight) return "the button is outside the window";
          if (button.scrollWidth > button.clientWidth + 1) return "the button's words are clipped";
          if (r.height > 48) return `the button is ${Math.round(r.height)}px tall`;
          if (row.getBoundingClientRect().right > row.closest(".card").getBoundingClientRect().right + 1) return "the pin row runs outside its card";
          return null;
        }, pinRow(id));
        if (problem) failures.push(`${combo}: ${id} pin: ${problem}`);
        await b().pause(150);
        await b().saveScreenshot(path.join(shots, `444-pin-${combo}-${id}.png`));
      }
    }
  }
}

const PARTS = {
  cards: cardsPart,
  pins: pinsPart,
  links: linksPart,
  privacy: privacyPart,
  wide: () => windowSizes("wide", [1280, 800]),
  narrow: () => windowSizes("narrow", [800, 600]),
  min: narrowestSizes,
  pinswide: () => pinScreens("wide", [1280, 800]),
  pinsnarrow: () => pinScreens("narrow", [800, 600]),
};

try {
  await PARTS[SHARD]();
} finally {
  await app.close();
}

if (failures.length) {
  console.error(`\n${failures.length} layout problem(s):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`FEATURE 444 PASSED (${SHARD}). Screenshots, where taken: ${shots}`);
