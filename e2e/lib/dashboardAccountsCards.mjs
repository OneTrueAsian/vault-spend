// VS-121 slice B: the Accounts and Transactions cards on the Dashboard, in the real app.
// New cards: What you own and owe, Property and valuables. Changed card: Recent transactions (20 rows in Full detail,
// Open full report). New Pin to Dashboard buttons on Accounts (two) and Transactions (one).
//
// Nine specs import this file, each setting VS443_SHARD, so that each fits the runner's 60-second ceiling:
//   "cards" (feature443_dashboard_account_cards.mjs): added through Add widget, net worth equal to the Net Worth tile
//     and the Accounts page, Full detail and sizes, kept over a restart
//   "pins" (…_pins.mjs): each Pin to Dashboard button puts its card on the Dashboard, the Transactions one from the More
//     menu, in a wide window and in a narrow one
//   "links" (…_links.mjs): Open full report opens the page, and Back to Dashboard returns
//   "privacy" (…_privacy.mjs): with Hide amounts on no card shows a figure
//   "wide", "narrow", "min" (…_screens*.mjs): each card at 1280x800, at 800x600 and at its narrowest Size, three styles,
//     light and dark, with long unbroken names
//   "pinswide", "pinsnarrow" (…_screens_pins*.mjs): the pin buttons on each page
// Each part uses its own throwaway data. Run all with: node e2e/run-all.mjs --spec=443 --concurrency=1 --keep-screens
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, dismissStatusMessages, launchApp, waitUntilOrDiagnose } from "../harness.mjs";
import { keepScreenshot } from "./keepScreens.mjs";
import { chooseModeUntil } from "./themeMode.mjs";
import { seedFixture } from "./seed.mjs";
import { makeTempDir } from "./tempDir.mjs";

// id: [name in Add widget and on the Detail menu, its Add widget group, default Size, narrowest Size, another Size]
const CARDS = {
  own_and_owe: ["What you own and owe", "Accounts", 6, 4, 8],
  property_valuables: ["Property and valuables", "Accounts", 6, 4, 4],
  recent_transactions: ["Recent transactions", "Transactions", 6, 4, 8],
};
const IDS = Object.keys(CARDS);
const WITH_DETAIL = ["property_valuables", "recent_transactions"];
const SHARD = globalThis.VS443_SHARD;
const SHARDS = ["cards", "pins", "links", "privacy", "wide", "narrow", "min", "pinswide", "pinsnarrow"];
assert.ok(SHARDS.includes(SHARD), `VS443_SHARD should name a part, got ${SHARD}`);
const LONG_NAMES = ["wide", "narrow", "min"].includes(SHARD);

// The figures, worked out by hand from the rows below, so that a mistake shared by the card, the tile and the page
// still fails. Checking is 1,200 less 24 rows of 10.00. The Visa (limit 5,000) has only a 250.00 payment, so it is
// overpaid and comes off the loan in what is owed. The savings account of 500.00 is hidden and still counts.
const NET_WORTH = "$107,276.47"; // own less owed (15,333.53 - 250.00)
const OWN = "$122,360.00"; // cash 2,360 + investments 40,000 + property 80,000
const PROPERTY = "$80,000.00"; // six things, so Summary leaves one out

const dbDir = await seedFixture(`
import datetime
today = datetime.date.today()
def account(name, kind, balance, hidden=0):
    cur.execute("INSERT INTO accounts (name, account_type, starting_balance, hidden) VALUES (?,?,?,?)", (name, kind, balance, hidden))
    return cur.lastrowid
def row(acct, days_ago, description, amount, key):
    cur.execute("INSERT INTO transactions(account_id,date,description,amount,category,category_source,fingerprint) VALUES(?,?,?,?,?,'user',?)",
                (acct, (today - datetime.timedelta(days=days_ago)).isoformat(), description, amount, "Shopping", key))
checking = account("B Checking", "checking", "1200.00")
account("B Rainy day", "savings", "900.00")
account("B Hidden savings", "savings", "500.00", 1)
account("B Brokerage", "investment", "40000.00")
visa = account("B Visa", "credit", "5000.00")
account("B Car loan", "loan", "15333.53")
for i in range(24):
    row(checking, i, "Payee %02d" % i, "-10.00", "b-%d" % i)
row(visa, 40, "B Overpayment", "250.00", "b-over")
things = [("B House", "real_estate", "60000.00"), ("B Car", "vehicle", "9000.00"), ("B Boat", "vehicle", "5000.00"),
          ("B Jewellery", "other", "3000.00"), ("B Piano", "other", "2000.00"), ("B Bicycle", "other", "1000.00")]
if ${LONG_NAMES ? "True" : "False"}:
    # Long unbroken names where the cards show them first. These shards check layout, not the figures above.
    long_account = account("Rainydaymoneymarketholdingaccountforemergencies", "checking", "4000000.00")
    row(long_account, 0, "Northshorehomeownersassociationmaintenanceassessment", "-3000000.00", "b-long")
    things.append(("Grandparentsgoldenanniversarycollectionofheirloomsilverware", "other", "70000.00"))
for name, kind, value in things:
    cur.execute("INSERT INTO assets (name, asset_type, value, valued_on) VALUES (?,?,?,?)", (name, kind, value, today.isoformat()))
`);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature443-");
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
async function useLayout(ids, { full = [] } = {}) {
  await nav("Dashboard"); // a style or mode change leaves the app on Settings
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  await setUiState("dashboard_layout", ids);
  const settings = (await uiState("dashboard_card_settings")) ?? { version: 2, cards: {} };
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

/** Full detail shows every property and 20 transactions. */
async function checkFull(when) {
  const seen = {
    property: await count(`${card("property_valuables")} [data-property-row]`),
    more: await count(`${card("property_valuables")} [data-property-more]`),
    recent: await count(`${card("recent_transactions")} .recent-transactions li`),
  };
  assert.deepEqual(seen, { property: LONG_NAMES ? 7 : 6, more: 0, recent: 20 }, `${when}: Full detail`);
}

// ---- Cards: added, matching the tile and the page, in Full detail, kept over a restart

async function checkSummary() {
  assert.equal(await count(`${card("property_valuables")} [data-property-row]`), 5, "Summary shows five properties");
  assert.equal(await text(`${card("property_valuables")} [data-property-more]`), "1 more");
  assert.equal(await text(`${card("property_valuables")} .account-group-total`), PROPERTY);
  assert.equal(await count(`${card("recent_transactions")} .recent-transactions li`), 8, "Summary shows eight transactions");
}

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
    assert.equal(await text(`${card(id)} .reports-section-title`), CARDS[id][0], `${id}: title`);
    assert.equal(await count(`${card(id)} .open-full-report`), 1, `${id}: one "Open full report" link`);
    assert.equal(await count(`${card(id)} .empty-state`), 0, `${id}: shows figures, not a message`);
    assert.ok(await exists(`${card(id)}[data-card-width="${CARDS[id][2]}"]`), `${id}: default Size`);
    assert.ok(!/NaN|undefined|Couldn't load/.test(await text(card(id))), `${id}: no NaN, undefined or load failure`);
  }
  await checkSummary();

  // Net worth: the card, the Net Worth tile and the Accounts page agree, with property, a hidden account and an overpaid card.
  const onCard = {
    net: await text(`${card("own_and_owe")} [data-own-owe-net]`),
    own: await text(`${card("own_and_owe")} [data-own-owe-total]`),
    key: await texts(`${card("own_and_owe")} [data-own-owe-key] li`),
  };
  assert.equal(onCard.net, `Net worth ${NET_WORTH}`, "the card's net worth");
  assert.equal(onCard.own, `What you own ${OWN}`, "the card's total owned");
  assert.equal(await text(`${card("stat_net_worth")} .stat-value`), NET_WORTH, "the Net Worth tile equals the card");
  assert.equal(await text(`${card("own_and_owe")} .hidden-accounts-note`), "Includes 1 hidden account.");

  await nav("Accounts");
  await until(async () => (await exists(".stats .stat-value")) && (await exists("section[data-own-owe] [data-own-owe-net]")), "the Accounts page should show what you own and owe");
  const tiles = await b().execute(() => Object.fromEntries([...document.querySelectorAll(".stats .stat")].map((s) => [s.querySelector(".stat-label")?.textContent, s.querySelector(".stat-value")?.textContent])));
  assert.equal(tiles["Net worth"], NET_WORTH, "the Accounts page's Net worth tile equals the card");
  assert.equal(tiles["What you own"], OWN);
  assert.equal(await text("section[data-own-owe] [data-own-owe-net]"), onCard.net, "the Accounts page's bar card shows the same net worth");
  assert.deepEqual(await texts("section[data-own-owe] [data-own-owe-key] li"), onCard.key, "the card's key equals the page's");
  assert.equal(await text("[data-property-assets] .account-group-total"), PROPERTY, "the page's property total equals the card");

  await showDashboard();
  await customize();
  for (const id of IDS) await setSize(id, CARDS[id][4]);
  for (const id of WITH_DETAIL) {
    const menu = await b().$(`${card(id)} button[aria-label^="Detail of "]`);
    await menu.scrollIntoView({ block: "center" });
    await chooseMenuOption(menu, { label: "Full detail" });
  }
  await done();
  await checkFull("as chosen");
  // The choice is saved in the background; closing the app before it lands loses it.
  await until(async () => {
    const saved = (await uiState("dashboard_card_settings")).cards;
    return WITH_DETAIL.every((id) => saved[id]?.detail === "full");
  }, "Full detail should be saved");

  await app.close();
  app = await launchApp({ dbDir });
  await showDashboard();
  for (const id of IDS) await until(() => exists(`${card(id)}[data-card-width="${CARDS[id][4]}"]`), `after a restart ${id} should still be ${CARDS[id][4]} of 12`);
  await checkFull("after a restart");
  assert.equal(await text(`${card("own_and_owe")} [data-own-owe-net]`), `Net worth ${NET_WORTH}`, "after a restart");
}

// ---- The Pin to Dashboard buttons

// [page in the sidebar, card id]; each button sits in [data-pin-row="<card id>"].
const PINS = [
  ["Accounts", "own_and_owe"],
  ["Accounts", "property_valuables"],
  ["Transactions", "recent_transactions"],
];
const pinRow = (id) => `[data-pin-row="${id}"]`;
const moreButton = ".page-actions .more-menu > button";

/** Opens the page and waits for its pin; the Transactions one is inside the More menu at every width. */
async function openPinPage(page, id, narrow) {
  await nav(page);
  // Before any menu is opened: the dismiss click lands outside it and would close it, and the closing menu still shows the pin for a moment.
  await dismissStatusMessages(b()); // the previous pin's message may sit over the button
  if (page === "Transactions") {
    await until(async () => (await text(moreButton)) === (narrow ? "More" : "⋯"), `Transactions should take its ${narrow ? "narrow" : "wide"} layout`);
    if (!(await exists(pinRow(id)))) await click(moreButton);
  }
  await until(() => exists(pinRow(id)), `${page} should show the ${id} pin`);
}

async function pin(page, id, narrow) {
  await openPinPage(page, id, narrow);
  await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), pinRow(id));
  const button = await (await b().$(pinRow(id))).$("button=Pin to Dashboard");
  await button.waitForExist({ timeout: 5000, timeoutMsg: `${page}: ${id} should offer "Pin to Dashboard"` });
  await button.click();
  await until(async () => (await savedLayout()).includes(id), `${id} should be saved in the layout`, 10000, savedLayout);
}

const pinned = async (id) => (await text(`${pinRow(id)} .pin-widget-pinned`))?.includes("Pinned ✓");

async function pinsPart() {
  // recent_transactions is a default card, so it is left off the layout first: every button is ready to pin.
  await b().setWindowSize(1280, 800);
  await useLayout(["stat_net_worth"]);
  for (const [page, id] of PINS) {
    await pin(page, id, false);
    await until(() => pinned(id), `${page}: the ${id} button should read "Pinned"`);
  }
  await showDashboard();
  assert.deepEqual(await savedLayout(), ["stat_net_worth", ...PINS.map((p) => p[1])], "each card was added once, in the order pinned");

  // The narrow window's Transactions pin, inside the More menu as it is in the wide one.
  await useLayout(["stat_net_worth"]);
  await b().setWindowSize(800, 600);
  await pin("Transactions", "recent_transactions", true);
  if (!(await exists(pinRow("recent_transactions")))) await click(moreButton);
  await until(() => pinned("recent_transactions"), "More menu: the button should read \"Pinned\"");
  await b().setWindowSize(1280, 800);
  await showDashboard(["recent_transactions"]);
  assert.deepEqual(await savedLayout(), ["stat_net_worth", "recent_transactions"]);
}

// ---- Open full report

const barShown = () => exists("[data-dashboard-return]");

async function linksPart() {
  await useLayout(IDS, { full: WITH_DETAIL });
  for (const [page, id] of PINS) {
    await showDashboard();
    await click(`${card(id)} .open-full-report`);
    await until(async () => (await barShown()) && (await text("h1.view-title")) === page, `${id}: ${page} should open with the way back`, 20000, () => text("h1.view-title"));
    await click("[data-dashboard-return-back]");
    await until(async () => (await exists(".dashboard-grid")) && !(await barShown()), "Back to Dashboard should show the Dashboard and drop the bar");
    await nav(page);
    await until(async () => (await text("h1.view-title")) === page, `the sidebar should open ${page}`);
    assert.equal(await barShown(), false, `${page}: no way back from the sidebar`);
  }
}

// ---- Hide amounts

async function privacyPart() {
  const ids = ["stat_net_worth", ...IDS];
  await useLayout(ids, { full: WITH_DETAIL });
  await showDashboard(ids);
  await checkFull("before hiding");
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
  }), ids);
  await until(async () => (await leaks()).length === 0, "no card should show a figure while amounts are hidden", 10000, leaks);
  for (const id of ids) await until(async () => (await text(card(id))).includes("••••"), `${id}: the mask should be on the card`, 10000);
  await b().saveScreenshot(path.join(shots, "443-hidden-dashboard.png"));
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
  const file = path.join(shots, `443-card-${name}.png`);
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
        if (!node.textContent.trim() || node.parentElement.closest(".sr-only, svg")) continue;
        for (const m of node.textContent.matchAll(/-?\$\d[\d,]*(\.\d+)?[kMBT]?/g)) {
          const lines = new Set(rectsOf(node, m.index, m.index + m[0].length).map((r) => Math.round(r.top / 4)));
          if (lines.size > 1) bad.push(`${id}: "${m[0]}" is drawn on ${lines.size} lines`);
        }
        if (rectsOf(node).some((r) => r.left < box.left - 1 || r.right > box.right + 1)) bad.push(`${id}: "${node.textContent.trim().slice(0, 40)}" runs outside its card`);
      }
      for (const el of cardEl.querySelectorAll("*")) {
        if (el.closest(".sr-only, svg") || !el.textContent.trim() || el.clientWidth === 0) continue;
        if (["hidden", "clip"].includes(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth + 1) bad.push(`${id}: "${el.textContent.trim().slice(0, 40)}" is clipped`);
      }
      // The parts of one row must not overlap.
      for (const [row, left, right] of [
        [".suggested-row", ".suggested-info", ".suggested-amt"],
        [".recent-transaction", ".recent-transaction-info", ".amount-col"],
        [".recent-transaction", ".recent-transaction-info", ".recent-transaction-category"],
        [".recent-transaction", ".recent-transaction-category", ".amount-col"],
      ]) {
        for (const line of cardEl.querySelectorAll(row)) {
          const a = line.querySelector(left), c = line.querySelector(right);
          if (a && c && textRects(a).some((x) => textRects(c).some((y) => touch(x, y)))) bad.push(`${id}: "${a.textContent.trim().slice(0, 40)}" runs into "${c.textContent.trim().slice(0, 40)}"`);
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

async function screensSetUp() {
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
    // The two cards with a detail choice as they are by default, too.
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
}

/** Each pin button, not yet pinned, in three styles, light and dark. The whole window is kept, so that how the button
 * sits among its neighbours shows: at the foot of each Accounts section, in the More menu of Transactions (the title row must stay on one line without it), and at the
 * foot of the More menu at both widths. */
async function pinScreens(size, [w, h]) {
  const narrow = size === "narrow";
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
      for (const [page, id] of PINS) {
        await nav(page);
        await clearSidebarName(); // before the More menu opens: it takes the focus off whatever has it
        await openPinPage(page, id, narrow);
        const problem = await b().execute((s, oneLine) => {
          const row = document.querySelector(s);
          row.scrollIntoView({ block: "center" });
          const button = row.querySelector("button");
          if (!button) return "no button";
          const r = button.getBoundingClientRect();
          if (r.left < 0 || r.right > window.innerWidth || r.top < 0 || r.bottom > window.innerHeight) return "the button is outside the window";
          if (button.scrollWidth > button.clientWidth + 1) return "the button's words are clipped";
          if (r.height > 48) return `the button is ${Math.round(r.height)}px tall`;
          if (!oneLine) return null;
          const middles = [...document.querySelectorAll(".page-actions > button, .page-actions > .import-controls > *")]
            .map((el) => el.getBoundingClientRect())
            .filter((x) => x.width > 0)
            .map((x) => x.top + x.height / 2);
          return Math.max(...middles) - Math.min(...middles) > 12 ? "the title row's buttons are on more than one line" : null;
        }, pinRow(id), page === "Transactions" && !narrow);
        if (problem) failures.push(`${combo}: ${id} pin: ${problem}`);
        await b().pause(150);
        await b().saveScreenshot(path.join(shots, `443-pin-${combo}-${id}.png`));
        if (page === "Transactions") await click(moreButton); // close the menu again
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
console.log(`FEATURE 443 PASSED (${SHARD}). Screenshots, where taken: ${shots}`);
