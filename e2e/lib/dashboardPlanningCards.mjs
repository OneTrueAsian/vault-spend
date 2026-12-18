// VS-121 slice A: the Budget, Recurring and Goals cards on the Dashboard, in the real app, on the practice household.
// New cards: Spending against the plan, Bills and income totals, Bill costs, Bill calendar. Changed cards: This month's
// budget (link), Upcoming bills and Savings goals (link, Full detail).
//
// Nine specs import this file, each setting VS442_SHARD, so that each fits the runner's 60-second ceiling:
//   "cards" (feature442_dashboard_planning_cards.mjs): added through Add widget with real figures and one link each,
//     sizes and Full detail, and a restart keeps them
//   "pins" (…_pins.mjs): each page's Pin to Dashboard button puts its card on the Dashboard
//   "links" (…_links.mjs): Open full report opens this month and the right Recurring view; the sidebar still opens List
//   "privacy" (…_privacy.mjs): with Hide amounts on neither the cards nor the Goals page shows a figure
//   "wide", "narrow", "min" (…_screens*.mjs): each card at 1280x800, at 800x600 and at its narrowest Size, three styles,
//     light and dark, with long unbroken names
//   "pinswide", "pinsnarrow" (…_screens_pins*.mjs): the pin rows on each page
// Each part uses its own throwaway data. Run all with: node e2e/run-all.mjs --spec=442 --concurrency=1 --keep-screens
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, dismissStatusMessages, launchApp, reclaimWindowFocus, waitUntilOrDiagnose, withFocusRetry } from "../harness.mjs";
import { keepScreenshot } from "./keepScreens.mjs";
import { chooseModeUntil } from "./themeMode.mjs";
import { isoDaysFromNow, monthFromNow } from "./dates.mjs";
import { seedMainHousehold } from "./practice-data/index.mjs";
import { makeTempDir } from "./tempDir.mjs";

// id: [name in Add widget and on the Detail menu, its Add widget group, default Size, narrowest Size, another Size]
const CARDS = {
  month_budget: ["This month's budget", "Budget", 6, 4, 8],
  budget_plan: ["Spending against the plan", "Budget", 6, 4, 8],
  upcoming_bills: ["Upcoming bills", "Recurring", 6, 4, 8],
  recurring_totals: ["Bills and income totals", "Recurring", 6, 4, 4],
  bill_calendar: ["Bill calendar", "Recurring", 8, 6, 12],
  bill_audit: ["Bill costs", "Recurring", 6, 4, 4],
  goals_overview: ["Savings goals", "Goals", 6, 4, 4],
};
const IDS = Object.keys(CARDS);
const WITH_DETAIL = ["budget_plan", "upcoming_bills", "bill_audit", "goals_overview"];
const SHARD = globalThis.VS442_SHARD;
const SHARDS = ["cards", "pins", "links", "privacy", "wide", "narrow", "min", "pinswide", "pinsnarrow"];
assert.ok(SHARDS.includes(SHARD), `VS442_SHARD should name a part, got ${SHARD}`);

const dbDir = makeTempDir("vaultspend-planning-cards-");
await seedMainHousehold(dbDir);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature442-");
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
/** The text of each match, spaces collapsed. */
const texts = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, " ").trim()), selector);
const text = async (selector) => (await texts(selector))[0] ?? null;
const click = async (selector) => {
  await b().execute((s) => document.querySelector(s)?.scrollIntoView({ block: "center" }), selector);
  await (await b().$(selector)).click();
};

// ---- The Dashboard

/** Waits until every card named is drawn and finished loading. */
async function showDashboard(ids = IDS) {
  await nav("Dashboard");
  await until(async () => {
    const state = await b().execute((list) => list.map((id) => document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`)?.textContent ?? null), ids);
    return state.every((t) => t !== null && !/Loading/.test(t));
  }, `the Dashboard should draw ${ids.join(", ")}`, 30000);
}

/** Saves a layout (and card settings) as the app would have, and reloads onto it. */
async function useLayout(ids, { full = [] } = {}) {
  await nav("Dashboard"); // a style or mode change leaves the app on Settings
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  await setUiState("dashboard_layout", ids);
  const settings = await uiState("dashboard_card_settings");
  for (const id of IDS) delete settings.cards[id];
  for (const id of full) settings.cards[id] = { detail: "full" };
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

/** Every Full detail addition is on its card. */
async function checkFull(when) {
  const seen = await b().execute((c) => {
    const count = (id, s) => document.querySelectorAll(`.dashboard-grid > [data-widget-id="${id}"] ${s}`).length;
    return {
      income: count("budget_plan", "[data-budget-income-line]"),
      planMore: count("budget_plan", "[data-plan-more]"),
      comingIn: count("upcoming_bills", "[data-coming-in] .suggested-row"),
      bills: count("bill_audit", "[data-bill-cost]"),
      billMore: count("bill_audit", "[data-bill-more]"),
      needs: count("goals_overview", "[data-goal-needs]"),
      days: count("goals_overview", "[data-goal-days]"),
      linked: count("goals_overview", "[data-goal-linked]"),
    };
  });
  assert.ok(seen.income === 1 && seen.planMore === 0, `${when}: Spending against the plan lists every category and the income line: ${JSON.stringify(seen)}`);
  assert.ok(seen.comingIn > 0, `${when}: Upcoming bills shows Coming in: ${JSON.stringify(seen)}`);
  assert.ok(seen.bills > 5 && seen.billMore === 0, `${when}: Bill costs lists every bill: ${JSON.stringify(seen)}`);
  assert.ok(seen.needs > 0 && seen.days > 0 && seen.linked > 0, `${when}: Savings goals shows each goal's extras: ${JSON.stringify(seen)}`);
}

// ---- Cards: added, sized, in Full detail, kept over a restart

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
  for (const id of IDS) {
    const seen = await b().execute((s) => {
      const el = document.querySelector(s);
      return { title: el.querySelector(".reports-section-title")?.textContent.trim(), text: el.textContent, empty: el.querySelector(".empty-state")?.textContent ?? null, links: el.querySelectorAll(".open-full-report").length, width: el.dataset.cardWidth };
    }, card(id));
    if (id === "month_budget") assert.match(seen.title, /budget$/i, `${id}: title`);
    else assert.equal(seen.title, CARDS[id][0], `${id}: title`);
    assert.equal(seen.empty, null, `${id}: shows figures, not a message`);
    assert.match(seen.text, /\$\s?\d/, `${id}: shows a figure`);
    assert.ok(!/NaN|undefined|Couldn't load/.test(seen.text), `${id}: no NaN, undefined or load failure in: ${seen.text}`);
    assert.equal(seen.links, 1, `${id}: one "Open full report" link`);
    assert.equal(seen.width, String(CARDS[id][2]), `${id}: default Size`);
  }

  // Two cards' figures against their pages.
  const planCard = await text(`${card("budget_plan")} [data-plan-total]`);
  const tilesCard = await texts(`${card("recurring_totals")} .stat-value`);
  await nav("Budget");
  await until(() => exists("[data-budget-summary] [data-plan-total]"), "the Budget page should show its plan total");
  assert.equal(planCard, await text("[data-budget-summary] [data-plan-total]"), "Spending against the plan equals the Budget page");
  await nav("Recurring");
  await until(() => exists(".buckets-view .stats .stat-value"), "the Recurring page should show its totals");
  assert.deepEqual(tilesCard, await texts(".buckets-view .stats .stat-value"), "Bills and income totals equal the Recurring page");

  await showDashboard();
  await customize();
  for (const id of IDS) await setSize(id, CARDS[id][4]);
  for (const id of WITH_DETAIL) {
    const menu = await b().$(`${card(id)} button[aria-label^="Detail of "]`);
    await menu.scrollIntoView({ block: "center" });
    await chooseMenuOption(menu, { label: "Full detail" });
  }
  await done();
  await until(() => exists(`${card("upcoming_bills")} [data-coming-in]`), "Full detail should show Coming in");
  await checkFull("as chosen");

  await app.close();
  app = await launchApp({ dbDir });
  await showDashboard();
  for (const id of IDS) await until(() => exists(`${card(id)}[data-card-width="${CARDS[id][4]}"]`), `after a restart ${id} should still be ${CARDS[id][4]} of 12`);
  await checkFull("after a restart");
}

// ---- The Pin to Dashboard buttons

// [page in the sidebar, Recurring view, where the button sits, card id]
const PINS = [
  ["Budget", null, "[data-month-budget-pin]", "month_budget"],
  ["Budget", null, "[data-budget-summary] > .card-head", "budget_plan"],
  ["Recurring", "List", '[data-pin-row="recurring_totals"]', "recurring_totals"],
  ["Recurring", "List", '[data-pin-row="upcoming_bills"]', "upcoming_bills"],
  ["Recurring", "Calendar", '[data-pin-row="bill_calendar"]', "bill_calendar"],
  ["Recurring", "Audit", '[data-pin-row="bill_audit"]', "bill_audit"],
  ["Goals", null, "[data-goals-pin]", "goals_overview"],
];
const activeView = () => text(".view-toggle .view-toggle-active");
async function chooseView(view) {
  await b().execute((label) => [...document.querySelectorAll(".view-toggle button")].find((x) => x.textContent.trim() === label)?.click(), view);
  await until(async () => (await activeView()) === view, `the Recurring page should show ${view}`);
}
async function openAt([page, view, where]) {
  await nav(page);
  if (view) {
    await until(() => exists(".view-toggle"), "the Recurring page should show its views");
    await chooseView(view);
  }
  await until(() => exists(where), `${page} should show ${where}`);
}

async function pinsPart() {
  // None of the seven is on this layout, three of them default cards, so every button is ready to pin.
  await useLayout(["stat_net_worth"]);
  for (const pin of PINS) {
    const [page, , where, id] = pin;
    await openAt(pin);
    await dismissStatusMessages(b()); // the previous pin's message may sit over the button
    await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), where);
    const button = await (await b().$(where)).$("button=Pin to Dashboard");
    await button.waitForExist({ timeout: 5000, timeoutMsg: `${page}: ${id} should offer "Pin to Dashboard"` });
    await button.click();
    await until(async () => (await text(`${where} .pin-widget-pinned`))?.includes("Pinned ✓"), `${page}: the ${id} button should read "Pinned"`);
    await until(async () => (await uiState("dashboard_layout")).includes(id), `${id} should be saved in the layout`, 10000, () => uiState("dashboard_layout"));
  }
  await showDashboard();
  assert.deepEqual(await uiState("dashboard_layout"), ["stat_net_worth", ...PINS.map((p) => p[3])], "each card was added once, in the order pinned");
}

// ---- Open full report

const barShown = () => exists("[data-dashboard-return]");
async function backToDashboard() {
  await (await b().$("[data-dashboard-return-back]")).click();
  await until(async () => (await exists(".dashboard-grid")) && !(await barShown()), "Back to Dashboard should show the Dashboard and drop the bar");
}

async function linksPart() {
  await useLayout(IDS);
  const monthOnPage = () => text(".month-label");
  await nav("Budget");
  await until(() => exists("[data-budget-summary]"), "the Budget page should show");
  const thisMonth = await monthOnPage();

  for (const id of ["budget_plan", "month_budget"]) {
    // Leave Budget on an earlier month.
    await nav("Budget");
    for (let i = 0; i < 2; i++) await click('button[aria-label="Previous month"]');
    await until(async () => (await monthOnPage()) !== thisMonth, "Budget should be on an earlier month");
    await showDashboard();
    assert.equal(await text(`${card("budget_plan")} .dashboard-spending > p`), thisMonth, "the card stays on this month");
    await click(`${card(id)} .open-full-report`);
    await until(async () => (await barShown()) && (await monthOnPage()) === thisMonth, `${id}: Budget should open on ${thisMonth} with the way back`, 20000, monthOnPage);
    await backToDashboard();
  }

  // Calendar, then Audit, then a card with no view of its own: none may carry the one before.
  for (const [id, view] of [["bill_calendar", "Calendar"], ["bill_audit", "Audit"], ["upcoming_bills", "List"], ["bill_audit", "Audit"], ["recurring_totals", "List"]]) {
    await showDashboard();
    await click(`${card(id)} .open-full-report`);
    await until(async () => (await barShown()) && (await activeView()) === view, `${id}: Recurring should open on ${view} with the way back`, 20000, activeView);
    await backToDashboard();
  }
  await showDashboard();
  await click(`${card("bill_calendar")} .open-full-report`);
  await until(async () => (await activeView()) === "Calendar", "Recurring should open on Calendar");
  await backToDashboard();
  await nav("Recurring");
  await until(async () => (await activeView()) === "List", "the sidebar should open Recurring on List", 20000, activeView);
  assert.equal(await barShown(), false, "no way back from the sidebar");

  // Goals, by keyboard.
  await showDashboard();
  const link = `${card("goals_overview")} .open-full-report`;
  const arrived = async () => (await text(".buckets-view h1.view-title")) === "Goals" && (await barShown());
  await withFocusRetry(b(), async () => {
    if (await arrived()) return;
    await reclaimWindowFocus(b());
    await b().execute((s) => document.querySelector(s)?.focus(), link);
    await b().keys("Enter");
    await until(arrived, "Enter on the link should open Goals with the way back", 3000);
  });
  await backToDashboard();
}

// ---- Hide amounts

async function privacyPart() {
  await useLayout(IDS, { full: WITH_DETAIL });
  await showDashboard();
  await checkFull("before hiding");
  await click("[data-privacy-toggle]");
  await until(() => exists('html[data-privacy="on"]'), "Hide amounts should turn on");
  const leaks = () => b().execute((ids) => ids.flatMap((id) => {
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
  await b().saveScreenshot(path.join(shots, "442-hidden-dashboard.png"));

  // The Goals page draws its own "needs $…/mo" line; no figure may show there either.
  await nav("Goals");
  await until(() => exists(".buckets-view [data-goal-needs]"), "the Goals page should show what a goal needs a month");
  await b().pause(500);
  await b().execute(() => document.querySelector(".buckets-view [data-goal-needs]").scrollIntoView({ block: "center" }));
  await b().saveScreenshot(path.join(shots, "442-hidden-goals-page.png"));
  const needs = await texts(".buckets-view [data-goal-needs]");
  assert.ok(needs.every((line) => line.includes("••••")), `with Hide amounts on, each "needs" figure is masked: ${JSON.stringify(needs)}`);
  const page = await b().execute(() => document.querySelector(".buckets-view").textContent);
  assert.deepEqual(page.match(/.{0,20}\$\s?\d.{0,10}/g) ?? [], [], "with Hide amounts on, the Goals page shows no dollar figure");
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
  const file = path.join(shots, `442-card-${name}.png`);
  await el.saveScreenshot(file);
  try { keepScreenshot(file); } catch (e) { console.error(`[keep-screens] could not keep ${file}: ${e.message}`); }
}

/** Split amounts, cards wider inside than out, text outside its card or clipped, and names running into amounts. */
const layoutProblems = () =>
  b().execute((ids) => {
    const bad = [];
    const rectsOf = (node, start = 0, end = node.textContent.length) => {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    const textRects = (el) => {
      const out = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.textContent.trim()) out.push(...rectsOf(node));
      return out;
    };
    const touch = (a, c) => a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
    for (const id of ids) {
      const cardEl = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      const inner = cardEl.querySelector(".card");
      if (inner.scrollWidth > inner.clientWidth + 1) bad.push(`${id}: the card's content is ${inner.scrollWidth}px wide in ${inner.clientWidth}px`);
      const box = inner.getBoundingClientRect();
      const walker = document.createTreeWalker(cardEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;
        if (!node.textContent.trim() || parent.closest(".sr-only, svg")) continue;
        for (const m of node.textContent.matchAll(/-?\$\d[\d,]*(\.\d+)?[kMBT]?/g)) {
          const lines = new Set(rectsOf(node, m.index, m.index + m[0].length).map((r) => Math.round(r.top / 4)));
          if (lines.size > 1) bad.push(`${id}: "${m[0]}" is drawn on ${lines.size} lines`);
        }
        // Inside a sideways-scrolling frame, text past the edge is reached by scrolling.
        if (!parent.closest(".report-card-scroll") && rectsOf(node).some((r) => r.left < box.left - 1 || r.right > box.right + 1)) {
          bad.push(`${id}: "${node.textContent.trim().slice(0, 40)}" runs outside its card`);
        }
      }
      // An amount and the "over" or "left" note beside it never run together.
      for (const row of cardEl.querySelectorAll(".category-bars tr")) {
        const amount = row.querySelector(".category-bars-amount"), note = row.querySelector(".category-bars-note");
        if (!amount || !note) continue;
        const range = document.createRange();
        range.selectNodeContents(amount);
        const a = range.getBoundingClientRect(), n = note.getBoundingClientRect();
        if (n.top < a.bottom && a.top < n.bottom && n.left - a.right < 4) bad.push(`${id}: "${amount.textContent.trim()}" runs into "${note.textContent.trim()}"`);
      }
      for (const el of cardEl.querySelectorAll("*")) {
        if (el.closest(".sr-only, svg, .progress-track") || el.matches(".report-card-scroll")) continue;
        if (!el.textContent.trim() || el.clientWidth === 0) continue;
        if (["hidden", "clip"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) bad.push(`${id}: "${el.textContent.trim().slice(0, 40)}" is clipped`);
      }
      for (const [row, left, right] of [[".suggested-row", ".suggested-info", ".suggested-amt"], [".dashboard-goal-line", ".dashboard-goal-name", ".dashboard-goal-amount"]]) {
        for (const line of cardEl.querySelectorAll(row)) {
          const a = line.querySelector(left), c = line.querySelector(right);
          if (a && c && textRects(a).some((x) => textRects(c).some((y) => touch(x, y)))) bad.push(`${id}: "${a.textContent.trim().slice(0, 40)}" runs into its amount`);
        }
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
}

/** Long unbroken merchant, goal, account and category names, placed where the cards show them first. */
async function addLongNames() {
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  const today = isoDaysFromNow(0);
  const bill = (merchant, amount) => invoke("create_recurring", { merchant, category: null, amount, cadence: "monthly", anchorDate: today, accountId: null });
  await bill("Northshorehomeownersassociationmaintenanceassessment", "-3000.00");
  await bill("Internationalconsultingretainerreimbursementpayments", "55.00");
  const accountId = await invoke("create_account", { name: "Rainydaymoneymarketholdingaccountforemergencies", accountType: "savings", startingBalance: "4000.00", institution: null, mask: null, iconKey: null });
  await invoke("create_bucket", { name: "Grandparentsgoldenanniversarycelebrationvoyage", targetAmount: "2500.00", targetDate: isoDaysFromNow(100), accountId, sinkingAmount: null, color: null, iconKey: null });
  const category = "Extraordinarilylongcategorynamewithoutspaces";
  await invoke("create_category", { name: category, iconKey: null });
  await invoke("set_budget", { category, period: monthFromNow(0), monthlyAmount: "9000.00", budgetGroup: "flexible" });
}

async function screensSetUp() {
  await addLongNames();
  await useLayout(IDS, { full: WITH_DETAIL });
  await showDashboard();
  await checkFull("for the screenshots");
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
  if (size === "wide") {
    // The four cards with a detail choice as they are by default, too.
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), "Default", "transparent");
    await chooseModeUntil(b(), chooseMode, "Light", "light");
    await useLayout(IDS);
    await showDashboard();
    for (const id of WITH_DETAIL) await shoot(card(id), `default-light-summary-${id}`);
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
  // The narrow calendar scrolls sideways, inside the card, as far as Saturday.
  const calendar = `${card("bill_calendar")} .report-card-scroll`;
  const scroll = await b().execute((s) => {
    const el = document.querySelector(s);
    el.scrollLeft = el.scrollWidth;
    const saturday = el.querySelectorAll(".cal-weekday")[6].getBoundingClientRect();
    return { content: el.scrollWidth, room: el.clientWidth, saturdayInView: saturday.right <= el.getBoundingClientRect().right + 1 };
  }, calendar);
  assert.ok(scroll.content > scroll.room, `the narrow bill calendar should scroll sideways: ${JSON.stringify(scroll)}`);
  assert.ok(scroll.saturdayInView, `scrolled to its end, the calendar shows Saturday: ${JSON.stringify(scroll)}`);
  await shoot(card("bill_calendar"), "retro-dark-min-bill_calendar-scrolled");
}

/** Each page's pin rows, not yet pinned, in three styles, light and dark. */
async function pinScreens(size, [w, h]) {
  await useLayout(["stat_net_worth"]);
  // One stop for each place a button shows: the two List rows are a screen apart, so each gets its own picture.
  for (const [style, palette] of STYLES) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await b().setWindowSize(w, h);
      const combo = `${style.toLowerCase()}-${theme}-${size}`;
      for (const pin of PINS) {
        const [, , where, id] = pin;
        await openAt(pin);
        await clearSidebarName();
        const problem = await b().execute((s) => {
          const row = document.querySelector(s);
          row.scrollIntoView({ block: "center" });
          const button = row.querySelector("button");
          if (!button) return "no button";
          const r = button.getBoundingClientRect();
          if (r.left < 0 || r.right > window.innerWidth) return "the button is outside the window";
          if (button.scrollWidth > button.clientWidth + 1) return "the button's words are clipped";
          return r.height > 48 ? `the button is ${Math.round(r.height)}px tall` : null;
        }, where);
        if (problem) failures.push(`${combo}: ${id} pin: ${problem}`);
        await b().pause(150);
        await b().saveScreenshot(path.join(shots, `442-pin-${combo}-${id}.png`));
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
console.log(`FEATURE 442 PASSED (${SHARD}). Screenshots, where taken: ${shots}`);
