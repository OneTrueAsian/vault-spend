// VS-120: the seven Investments cards on the Dashboard, in the real app, on the practice household.
//   - added through Add widget (from the seeded layout without them), each has its title, real figures and one "Open full report" link
//   - every figure equals what the Investments page shows; Accumulation & projection also in Full detail
//   - a holding is added and then repriced on the page, going back to the Dashboard by the sidebar only: the Investments
//     tile and Portfolio summary still agree (they differ only by investment accounts with a balance and no holdings)
//   - a restart keeps the cards, their figures and Full detail
//   - "Open full report" opens Investments on the card's tab with a way back, by mouse and by keyboard
//   - a pinned investment card opens Holdings at the LAST account, by mouse and by keyboard (whether the Back to
//     Dashboard bar is in view is logged, not asserted)
//   - screenshots of each card (Default, Futuristic, Retro; light and dark; 1280x800 and 800x600) and at its narrowest
//     Size, with checks that no amount is split over two lines, no card scrolls sideways, Target allocation shows all
//     four columns with no cell covered, and every Full detail figure of Accumulation & projection can be read uncovered
//
//   - at 1280x800 Accumulation & projection, at its default Size in Full detail, shows all six columns without scrolling
//
// Four specs import this file, each setting VS441_SHARD, so that each fits the runner's 60-second ceiling:
//   "behaviour" (feature441_…_cards.mjs): everything up to the screenshots
//   "wide" (…_screens.mjs): the 1280x800 screenshots and layout checks
//   "narrow" (…_screens_narrow.mjs): the 800x600 ones
//   "min" (…_screens_min.mjs): each card's narrowest Size
// Each part uses its own throwaway data. Run all four with: node e2e/run-all.mjs --spec=441 --concurrency=1 --keep-screens
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, dismissStatusMessages, launchApp, reclaimWindowFocus, waitUntilOrDiagnose, withFocusRetry } from "../harness.mjs";
import { keepScreenshot } from "./keepScreens.mjs";
import { chooseModeUntil } from "./themeMode.mjs";
import { seedMainHousehold } from "./practice-data/index.mjs";
import { makeTempDir } from "./tempDir.mjs";

// id: [card title and name in Add widget, Investments tab its link opens, narrowest Size in twelfths]
const CARDS = {
  portfolio_summary: ["Portfolio summary", "holdings", 4],
  portfolio_history: ["Portfolio value over time", "holdings", 4],
  holdings: ["Holdings", "holdings", 6],
  allocation: ["Allocation", "mix", 4],
  target_allocation: ["Target allocation", "mix", 4],
  goal_projection: ["Goal projection", "growth", 4],
  money_put_in: ["Accumulation & projection", "money-in", 6],
};
const IDS = Object.keys(CARDS);
const SHARD = globalThis.VS441_SHARD;
assert.ok(["behaviour", "wide", "narrow", "min"].includes(SHARD), `VS441_SHARD should name a part, got ${SHARD}`);
const LEFT_OUT = "Accounts without holdings aren't included.";

const dbDir = makeTempDir("vaultspend-investment-cards-");
await seedMainHousehold(dbDir);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature441-");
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
const setUiState = async (key, value) => {
  const generation = await invoke("get_current_generation");
  await invoke("set_profile_ui_state", { key, value: JSON.stringify(value), expectedGeneration: generation });
};
const uiState = async (key) => JSON.parse(await invoke("get_profile_ui_state", { key }));

/** The text of each match, spaces collapsed. */
const texts = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((e) => e.textContent.replace(/\s+/g, " ").trim()), selector);
const text = async (selector) => (await texts(selector))[0] ?? null;
/** The cells of each matching table row. */
const tableRows = (selector) => b().execute((s) => [...document.querySelectorAll(s)].map((tr) => [...tr.children].map((td) => td.textContent.trim())), selector);
const cents = (amount) => {
  const value = Math.round(parseFloat(String(amount).replace(/[$,+]/g, "")) * 100);
  assert.ok(Number.isFinite(value), `"${amount}" should read as an amount`);
  return value;
};

// ---- The Dashboard's cards

async function showDashboard() {
  await nav("Dashboard");
  await until(async () => {
    const state = await b().execute((ids) => ids.map((id) => {
      const el = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      return el ? el.textContent : null;
    }), IDS);
    return state.every((t) => t !== null && !/Loading/.test(t));
  }, "all seven Investments cards should be drawn and finished loading", 30000);
}

async function readCards({ full }) {
  const c = (id, rest) => `${card(id)} ${rest}`;
  const holdings = await b().execute((s) => [...document.querySelectorAll(`${s} .holding-rows li`)].map((li) =>
    ["symbol", "account", "value", "gain"].map((part) => li.querySelector(`[data-part="${part}"]`).textContent.replace(/\s+/g, " ").trim())), card("holdings"));
  const lines = (id) => texts(c(id, "p.modal-message-secondary"));
  return {
    fresh: { summary: (await lines("portfolio_summary")).filter((l) => l !== LEFT_OUT), holdings: await lines("holdings") },
    assumptions: await lines("goal_projection"),
    portfolio_summary: await texts(c("portfolio_summary", ".stat-value")),
    portfolio_history: await tableRows(c("portfolio_history", ".chart-fit .sr-only tbody tr")),
    holdings,
    allocation: await texts(c("allocation", ".chart-legend-item")),
    target_allocation: {
      rows: await tableRows(c("target_allocation", "table.ledger tbody tr")),
      summary: await text(c("target_allocation", ".report-card-scroll ~ p")),
    },
    goal_projection: {
      stats: await texts(c("goal_projection", ".stat-value")),
      rows: await tableRows(c("goal_projection", ".chart-fit .sr-only tbody tr")),
    },
    money_put_in: full
      ? {
          rows: await tableRows(c("money_put_in", "table.ledger tbody tr")),
          total: (await tableRows(c("money_put_in", "table.ledger tfoot tr")))[0] ?? null,
          note: await text(c("money_put_in", "p.modal-message-secondary")),
        }
      : {
          stats: await texts(c("money_put_in", ".stat-value")),
          note: await text(c("money_put_in", "p.modal-message-secondary")),
        },
  };
}

async function checkCards(expected, when, { full = true } = {}) {
  await showDashboard();
  const freshness = [`${expected.priced} of ${expected.count} priced today`, "Prices are entered by hand."];
  const wanted = {
    fresh: { summary: freshness, holdings: freshness },
    assumptions: [`Starting balance: ${expected.portfolioValue} (your portfolio's value)`, "Added each month: $500.00", "Yearly return: 6%", "Years: 25"],
    ...expected.cards,
    money_put_in: full ? expected.moneyFull : expected.moneySummary,
  };
  let actual;
  await until(async () => {
    actual = await readCards({ full });
    return JSON.stringify(actual) === JSON.stringify(wanted);
  }, `${when}: the cards should settle on the page's figures`, 20000, () => actual).catch((e) => {
    assert.deepEqual(actual, wanted, `${when}: ${e.message}`);
  });
}

/** The Investments tile against Portfolio summary: they may differ only by investment accounts with no holdings. */
async function checkTile(when) {
  await showDashboard();
  const accounts = await invoke("list_accounts");
  const holdings = await invoke("list_holdings");
  const without = accounts.filter((a) => a.account_type === "investment" && !holdings.some((h) => h.account_id === a.id));
  const otherCash = without.reduce((sum, a) => sum + cents(a.current_balance), 0);
  let seen;
  await until(async () => {
    seen = {
      tile: await text(`[data-widget-id="stat_investments"] .stat-value`),
      summary: (await texts(`${card("portfolio_summary")} .stat-value`))[0],
      holdings: holdings.reduce((sum, h) => sum + cents(h.value), 0) / 100,
      without: without.map((a) => `${a.name} ${a.current_balance}`),
    };
    return cents(seen.tile) - cents(seen.summary) === otherCash && cents(seen.summary) === Math.round(seen.holdings * 100);
  }, `${when}: the Investments tile should be Portfolio summary's value plus the accounts with no holdings`, 20000, () => seen);
  assert.equal(otherCash, 25000, `${when}: only the cash-only account has no holdings`);
  const noted = (await texts(`${card("portfolio_summary")} p.modal-message-secondary`)).includes(LEFT_OUT);
  assert.ok(noted, `${when}: Portfolio summary says an account without holdings is left out`);
  console.log(`[tile] ${when}: tile ${seen.tile}, Portfolio summary ${seen.summary}, accounts with no holdings: ${seen.without.join(", ") || "none"}`);
  return { tile: cents(seen.tile), summary: cents(seen.summary) };
}

// ---- The Investments page

const panel = (tab) => `#investments-panel-${tab}`;
async function openTab(tab) {
  await (await b().$(`#investments-tab-${tab}`)).click();
  await (await b().$(panel(tab))).waitForDisplayed({ timeout: 10000 });
}
async function openInvestments(tab) {
  await nav("Investments");
  await (await b().$(`#investments-tab-${tab}`)).waitForExist({ timeout: 15000 });
  await openTab(tab);
}

/** Every holding on the page, in page order: [symbol, account, value, gain]. */
const pageHoldings = () =>
  b().execute((s) => [...document.querySelectorAll(`${s} h2.reports-section-title`)].flatMap((h2) =>
    [...h2.parentElement.querySelectorAll("tbody tr")].map((tr) =>
      [tr.querySelector(".account-name-cell").textContent.trim(), h2.textContent.trim(), tr.children[4].textContent.trim(), tr.children[6].textContent.trim()])), panel("holdings"));

/** Reads every tab of the page and returns what each card should show. */
async function pageFigures() {
  await openInvestments("holdings");
  await until(() => exists(`${panel("holdings")} table.ledger tbody tr`), "the page's holdings should load", 30000);
  const stats = await texts(`${panel("holdings")} .stats .stat-value`);
  const history = await tableRows(`${panel("holdings")} [data-portfolio-history] .chart-fit .sr-only tbody tr`);
  const all = await pageHoldings();
  const top = [...all].sort((x, y) => cents(y[2]) - cents(x[2])).slice(0, 5).map(([symbol, account, value, gain]) => [symbol, account, value, `Gain/loss ${gain}`]);

  await openTab("mix");
  await until(() => exists(`${panel("mix")} .donut-with-legend`), "the page's allocation should load");
  const allocation = await texts(`${panel("mix")} .donut-with-legend .chart-legend-item`);
  const targetRows = await b().execute((s) => [...document.querySelectorAll(`${s} [data-target-allocation] tbody tr`)].filter((tr) => tr.querySelector("[data-drift]")).map((tr) => {
    const [name, now, target, drift] = tr.children;
    const saved = target.querySelector("input").value;
    return [name.textContent.trim(), now.textContent.trim(), saved ? `${saved}%` : "—", drift.textContent.trim()];
  }), panel("mix"));
  const target = { rows: targetRows, summary: await text(`${panel("mix")} [data-target-total]`) };

  await openTab("growth");
  await until(() => exists(`${panel("growth")} .stats .stat-value`), "the page's projection should load");
  const goal = { stats: await texts(`${panel("growth")} .stats .stat-value`), rows: await tableRows(`${panel("growth")} .chart-fit .sr-only tbody tr`) };

  await openTab("money-in");
  await until(() => exists("[data-acc-summary-table] tbody tr"), "the page's Money put in should load");
  const rows = await tableRows("[data-acc-summary-table] tbody tr");
  const total = (await tableRows("[data-acc-total-row]"))[0];
  const note = await text("[data-acc-total-note]");
  const projected = await text("[data-acc-total-projected]");

  const cards = { portfolio_summary: stats, portfolio_history: history, holdings: top, allocation, target_allocation: target, goal_projection: goal };
  for (const [id, value] of Object.entries(cards)) assert.ok((value.rows ?? value).length > 0, `${id}: the page has figures to compare with`);
  return {
    cards,
    // The card's total leaves the page's caption off: its note says the same.
    moneyFull: { rows, total: [...total.slice(0, 5), projected], note },
    moneySummary: { stats: [total[1], total[2], total[3], total[4], projected], note },
    portfolioValue: stats[0],
    count: all.length,
    priced: (await invoke("list_holdings")).filter((h) => h.day_gain_loss !== null).length,
  };
}

/** Adds a holding with the page's own form, to an account that already has holdings. */
async function addHolding(symbol, accountId) {
  await openInvestments("holdings");
  await (await (await b().$(panel("holdings"))).$("button=Add holding")).click();
  const form = await b().$(`${panel("holdings")} form.labeled-field-form`);
  await form.waitForExist({ timeout: 10000 });
  await chooseMenuOption(await form.$('button[aria-label^="Account"]'), { value: String(accountId) });
  await (await form.$("input[placeholder='e.g. AAPL']")).setValue(symbol);
  await (await form.$("input[placeholder='0']")).setValue("10");
  const [price, paid] = await form.$$("input[placeholder='0.00']");
  await price.setValue("100.00");
  await paid.setValue("800.00");
  await (await form.$("button=Save")).click();
  await until(async () => (await pageHoldings()).some(([s, , value]) => s === symbol && value === "$1,000.00"), "the new holding should show at $1,000.00 on the page");
}

/** Reprices a holding the way the page does it: click the price, type, Enter. Set as React hears it, so no window focus is needed. */
async function reprice(symbol, price, value) {
  await openInvestments("holdings");
  const inRow = (s, sym, action, v) => {
    const row = [...document.querySelectorAll(`${s} tbody tr`)].find((tr) => tr.querySelector(".account-name-cell")?.textContent.trim() === sym);
    const input = row.querySelector(".amount-edit-input");
    if (action === "open") row.querySelector(".amount-editable").click();
    else if (action === "type") {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, v);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (action === "enter") input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return row.querySelector(".amount-edit-input")?.value ?? null;
  };
  await b().execute(inRow, panel("holdings"), symbol, "open");
  await until(async () => (await b().execute(inRow, panel("holdings"), symbol, "read")) !== null, "the price should become editable");
  await b().execute(inRow, panel("holdings"), symbol, "type", price);
  await until(async () => (await b().execute(inRow, panel("holdings"), symbol, "read")) === price, `the price box should hold ${price}`);
  await b().execute(inRow, panel("holdings"), symbol, "enter");
  await until(async () => (await pageHoldings()).some(([s, , v]) => s === symbol && v === value), `the repriced holding should show at ${value} on the page`);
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

/** A card's link, then Back to Dashboard. */
async function openAndReturn(id, open) {
  const tab = CARDS[id][1];
  await showDashboard();
  await b().execute((s) => document.querySelector(s).scrollIntoView({ block: "center" }), `${card(id)} .open-full-report`);
  await open(`${card(id)} .open-full-report`);
  await until(() => selected(`investments-tab-${tab}`), `"Open full report" on ${id} should open Investments on the ${tab} tab`);
  await until(() => exists("[data-dashboard-return]"), `${id}: Investments should show the way back`);
  await (await b().$("[data-dashboard-return-back]")).click();
  await until(async () => (await exists(".dashboard-grid")) && !(await exists("[data-dashboard-return]")), "Back to Dashboard should show the Dashboard and drop the bar");
}

/** Enter on a link, retried if the window lost focus. `arrived` says the link has done its job. */
const pressEnter = (link, arrived) =>
  withFocusRetry(b(), async () => {
    if (await arrived()) return;
    await reclaimWindowFocus(b());
    await b().execute((s) => document.querySelector(s)?.focus(), link);
    await b().keys("Enter");
    await until(arrived, "Enter on the link should open it", 3000);
  });

// ---- The pinned investment card

/** Pinned cards are found by comparing the id in script: account names hold apostrophes. */
async function jumpFromPin(account, how) {
  await showDashboard();
  const marked = await b().execute((id) => {
    const widget = [...document.querySelectorAll("[data-widget-id]")].find((el) => el.dataset.widgetId === id);
    const link = widget?.querySelector('.clickable-row[role="link"]');
    if (!link) return false;
    link.setAttribute("data-e2e-pin", "");
    link.scrollIntoView({ block: "center" });
    return true;
  }, `investment:${account}`);
  assert.ok(marked, `the pinned card for ${account} should be on the Dashboard with its link`);
  const state = () => b().execute((name, s) => {
    const heading = [...document.querySelectorAll(`${s} h2.reports-section-title`)].find((h) => h.textContent.trim() === name);
    if (!heading) return null;
    const box = (el) => (el ? { top: Math.round(el.getBoundingClientRect().top), bottom: Math.round(el.getBoundingClientRect().bottom) } : null);
    return { focused: document.activeElement === heading, heading: box(heading), bar: box(document.querySelector("[data-dashboard-return]")), viewport: window.innerHeight };
  }, account, panel("holdings"));
  if (how === "keyboard") await pressEnter("[data-e2e-pin]", async () => (await state())?.focused === true);
  else await (await b().$("[data-e2e-pin]")).click();
  await until(async () => (await state())?.focused === true, `the pinned card should open Holdings with ${account}'s heading focused (${how})`, 20000, state);
  await b().pause(500);
  const seen = await state();
  assert.ok(await selected("investments-tab-holdings"), "on the Holdings tab");
  assert.ok(seen.heading.top >= 0 && seen.heading.bottom <= seen.viewport, `${account}'s heading should be in view: ${JSON.stringify(seen)}`);
  assert.ok(seen.bar, "the Back to Dashboard bar should be on the page");
  const barInView = seen.bar.top >= 0 && seen.bar.bottom <= seen.viewport;
  console.log(`[pin] ${how}: Back to Dashboard bar ${barInView ? "IS" : "is NOT"} within the viewport (bar ${seen.bar.top} to ${seen.bar.bottom}, heading ${seen.heading.top}, viewport height ${seen.viewport})`);
  const file = path.join(shots, `441-pin-jump-${how}.png`);
  await b().saveScreenshot(file);
  await (await b().$("[data-dashboard-return-back]")).click();
  await until(async () => (await exists(".dashboard-grid")) && !(await exists("[data-dashboard-return]")), "Back to Dashboard should show the Dashboard and drop the bar");
}

// ---- Screenshots and layout

async function shoot(selector, name) {
  const el = await b().$(selector);
  await el.scrollIntoView({ block: "center" });
  await b().pause(150);
  const file = path.join(shots, `441-card-${name}.png`);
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

/** Whether every cell of a card's table can be read: its text stays inside the cell and is what is on top at that spot.
 * With `scroll`, a wide table is scrolled to bring each cell out from under the pinned first column, as a person would. */
const cellProblems = (id, { scroll = false } = {}) =>
  b().execute((selector, cardId, mayScroll) => {
    const bad = [];
    const cardEl = document.querySelector(selector);
    const table = cardEl.querySelector("table.ledger");
    if (!table) return [`${cardId}: no table`];
    const frame = table.closest(".report-card-scroll");
    if (!mayScroll && frame.scrollWidth > frame.clientWidth + 1) bad.push(`${cardId}: the table is ${frame.scrollWidth}px wide in ${frame.clientWidth}px, so a column is out of view`);
    for (const row of table.querySelectorAll("tr")) {
      for (const [column, cell] of [...row.children].entries()) {
        cell.scrollIntoView({ block: "center", inline: "nearest" });
        if (mayScroll) {
          frame.scrollLeft = 0;
          if (column > 0) frame.scrollLeft = cell.getBoundingClientRect().left - frame.getBoundingClientRect().left - row.children[0].getBoundingClientRect().width;
        }
        const box = cell.getBoundingClientRect(), view = frame.getBoundingClientRect();
        const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            if (r.width === 0) continue;
            const what = `${cardId}: "${node.textContent.trim()}"`;
            if (r.left < box.left - 1 || r.right > box.right + 1) bad.push(`${what} spills out of its cell`);
            if (r.left < view.left - 1 || r.right > view.right + 1) bad.push(`${what} cannot be brought into view`);
            // Just inside each end and in the middle.
            for (const x of [r.left + 1, r.left + r.width / 2, r.right - 1]) {
              const top = document.elementFromPoint(x, r.top + r.height / 2);
              if (!top || !cell.contains(top)) { bad.push(`${what} is covered by "${top?.textContent.trim().slice(0, 40) ?? "nothing"}"`); break; }
            }
          }
        }
      }
    }
    frame.scrollLeft = 0;
    const size = `${frame.scrollWidth}/${frame.clientWidth}`;
    return bad.length ? [...bad, `${cardId}: table scrollWidth/clientWidth ${size}`] : bad;
  }, card(id), id, scroll);

const failures = [];
/** Layout checks and screenshots of all seven, as the Dashboard is drawn now. */
async function inspect(combo) {
  await showDashboard();
  await dismissStatusMessages(b()); // a message over a card would read as something covering it
  await clearSidebarName();
  await b().pause(300);
  for (const line of await layoutProblems()) failures.push(`${combo}: ${line}`);
  for (const line of await cellProblems("target_allocation")) failures.push(`${combo}: ${line}`);
  for (const line of await cellProblems("money_put_in", { scroll: true })) failures.push(`${combo}: ${line}`);
  for (const id of IDS) await shoot(card(id), `${combo}-${id}`);
}

// ---- Setting up

const chooseMode = async (label) => (await b().$(`//div[contains(@class,'sidebar-controls')]//div[@role='group']/button[normalize-space()='${label}']`)).click();
const STYLES = [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]];
const MODES = [["Light", "light"], ["Dark", "dark"]];

/** Takes the seven cards, and Accumulation's saved Full detail, off the seeded layout. */
async function removeCards() {
  const layout = await uiState("dashboard_layout");
  await setUiState("dashboard_layout", layout.filter((id) => !IDS.includes(id)));
  const settings = await uiState("dashboard_card_settings");
  for (const id of IDS) delete settings.cards[id];
  await setUiState("dashboard_card_settings", settings);
}

/** The practice household's investment accounts all have holdings; this one has only cash, the case where tile and summary differ. */
const addCashOnlyAccount = () => invoke("create_account", { name: "Cash Only Brokerage", accountType: "investment", startingBalance: "250.00", institution: null, mask: null, iconKey: null });

async function fullMoneyDetail() {
  await customize();
  const detail = await b().$(`${card("money_put_in")} button[aria-label^="Detail of Accumulation"]`);
  await detail.scrollIntoView({ block: "center" });
  await chooseMenuOption(detail, { label: "Full detail" });
  await until(() => exists(`${card("money_put_in")} table.ledger tbody tr`), "Full detail should show the table per account");
  await done();
}

/** The state the behaviour part leaves behind, set up directly: the seven cards at their default Size with
 * Accumulation & projection in Full detail, the cash-only account, and one more holding priced today. */
async function setUpScreens() {
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  await removeCards();
  await setUiState("dashboard_layout", [...(await uiState("dashboard_layout")), ...IDS]);
  await addCashOnlyAccount();
  const accountId = (await invoke("list_holdings"))[0].account_id;
  const id = await invoke("create_holding", { accountId, symbol: "ZZTEST", name: "ZZTEST", shares: "10", price: "100.00", costBasis: "800.00", assetClass: null });
  await invoke("update_holding_price", { id, price: "150.00" });
  await b().refresh();
  await until(() => exists(card("money_put_in")), "the Dashboard should show the Investments cards", 30000);
  await showDashboard();
  await fullMoneyDetail();
}

/** At its default Size in a 1280px window, Accumulation & projection shows all six columns without scrolling. */
async function checkMoneyFits(combo) {
  const [size, content, room] = await b().execute((s) => {
    const el = document.querySelector(s);
    const region = el.querySelector(".report-card-scroll");
    return [el.dataset.cardWidth, region.scrollWidth, region.clientWidth];
  }, card("money_put_in"));
  if (size !== "8") failures.push(`${combo}: Accumulation & projection should be at its default Size, 8 of 12, got ${size}`);
  if (content > room) failures.push(`${combo}: Accumulation & projection's table is ${content}px wide in ${room}px, so it scrolls sideways`);
}

/** The sidebar's hover or focus name would cover part of a card in a narrow window: drop focus and rest the pointer
 * in the page's top right corner, clear of the sidebar and of every chart. */
async function clearSidebarName() {
  const x = await b().execute(() => { document.activeElement?.blur(); return window.innerWidth - 30; });
  await b().action("pointer").move({ x, y: 4 }).perform(true);
}

try {
  if (SHARD !== "behaviour") await screens();
  else await behaviour();
} finally {
  await app.close();
}

async function behaviour() {
  // 1. Take the seven cards (and Accumulation's saved Full detail) off the seeded layout, then add them the way a person does.
  await until(() => exists(".dashboard-grid"), "the Dashboard should show", 30000);
  await removeCards();
  await addCashOnlyAccount();
  await b().refresh();
  await until(async () => (await exists(".dashboard-grid > [data-widget-id]")) && !(await exists(card("money_put_in"))), "the Dashboard should show without the Investments cards", 30000);
  await customize();
  await (await b().$("button=+ Add widget")).click();
  await until(() => exists('[role="dialog"] .widget-group-title'), "the Add widget dialog should open");
  for (const [name] of Object.values(CARDS)) {
    const added = await b().execute((label) => {
      const title = [...document.querySelectorAll('[role="dialog"] .widget-group-title')].find((t) => t.textContent.trim() === "Investments");
      const row = [...(title?.parentElement.querySelectorAll("li") ?? [])].find((li) => li.querySelector(".category-manage-name").textContent === label);
      const button = row?.querySelector("button");
      if (!button || button.disabled) return false;
      button.click();
      return true;
    }, name);
    assert.ok(added, `Add widget lists "${name}" under Investments, ready to add`);
    await until(() => b().execute((label) => [...document.querySelectorAll('[role="dialog"] li')].some((li) => li.querySelector(".category-manage-name")?.textContent === label && li.querySelector("button")?.textContent.trim() === "Added"), name), `"${name}" should show as Added`);
  }
  await b().execute(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === "Done")?.click());
  await until(async () => !(await exists('[role="dialog"]')), "the Add widget dialog should close");
  await done();

  // 2. Every card says something real.
  await showDashboard();
  await until(() => exists(`${card("money_put_in")} .stat-value`), "Accumulation & projection should show its totals", 30000);
  for (const id of IDS) {
    const seen = await b().execute((s) => {
      const el = document.querySelector(s);
      return { title: el.querySelector(".reports-section-title")?.textContent.trim(), text: el.textContent, empty: el.querySelector(".empty-state")?.textContent ?? null, links: el.querySelectorAll(".open-full-report").length };
    }, card(id));
    assert.equal(seen.title, CARDS[id][0], `${id}: title`);
    assert.equal(seen.empty, null, `${id}: shows figures, not a message`);
    assert.match(seen.text, id === "target_allocation" ? /\d%/ : /\$\d/, `${id}: shows a figure`);
    assert.ok(!/NaN|undefined|Couldn't load/.test(seen.text), `${id}: no NaN, undefined or load failure in: ${seen.text}`);
    assert.equal(seen.links, 1, `${id}: one "Open full report" link`);
  }

  // 3. The cards equal the page, and the tile agrees with Portfolio summary.
  const first = await pageFigures();
  await checkCards(first, "as added", { full: false });
  const before = await checkTile("as added");

  // 4. Accumulation & projection in Full detail: the page's table.
  await fullMoneyDetail();
  await checkCards(first, "in Full detail");

  // 5. Add a holding, then reprice it. Only the sidebar in between: a reload would hide a stale tile.
  const holdingsBefore = await invoke("list_holdings");
  const account = holdingsBefore[0].account_id;
  await addHolding("ZZTEST", account);
  const added = await checkTile("after adding a holding");
  assert.equal(added.summary - before.summary, 100000, "Portfolio summary rose by the new holding");
  assert.equal(added.tile - before.tile, 100000, "and so did the Investments tile");
  await reprice("ZZTEST", "150.00", "$1,500.00");
  const repriced = await checkTile("after repricing it");
  assert.equal(repriced.summary - added.summary, 50000, "Portfolio summary rose with the price");
  assert.equal(repriced.tile - added.tile, 50000, "and so did the Investments tile");
  const changed = await pageFigures();
  assert.equal(changed.priced, 1, "the repriced holding has a price from today");
  await checkCards(changed, "after adding and repricing");

  // 6. A restart keeps the cards, their figures and Full detail.
  await app.close();
  app = await launchApp({ dbDir });
  await checkCards(changed, "after a restart");
  await checkTile("after a restart");

  // 7. Each card's link opens its tab. Money put in goes first, so the others follow a visit to another tab.
  for (const id of ["money_put_in", ...IDS]) await openAndReturn(id, async (link) => (await b().$(link)).click());
  // Opening an account from the page's Money put in table remembers that tab for the next visit; a card's link must still win.
  await openInvestments("money-in");
  await (await b().$("[data-acc-open]")).click();
  await until(async () => !(await exists(panel("money-in"))), "the account's Details page should open");
  await openAndReturn("portfolio_summary", async (link) => (await b().$(link)).click());
  await openAndReturn("target_allocation", (link) => pressEnter(link, () => selected("investments-tab-mix")));

  // 8. A pinned investment card opens Holdings at the LAST account.
  await b().setWindowSize(1280, 800);
  await openInvestments("holdings");
  const accountNames = await texts(`${panel("holdings")} h2.reports-section-title`);
  const last = accountNames.at(-1);
  assert.ok(accountNames.length > 1, `the practice household has holdings in several accounts, got ${accountNames}`);
  await showDashboard();
  const current = await uiState("dashboard_layout");
  await setUiState("dashboard_layout", [`investment:${last}`, ...current]);
  await b().refresh();
  await until(() => exists(".dashboard-grid > [data-widget-id]"), "the Dashboard should show again", 30000);
  await jumpFromPin(last, "mouse");
  await jumpFromPin(last, "keyboard");
}

async function screens() {
  await setUpScreens();
  if (SHARD === "min") await narrowestSizes();
  else await windowSizes();
}

async function windowSizes() {
  // 9. Screenshots and layout at each card's default width, Accumulation in Full detail.
  const [size, [w, h]] = SHARD === "wide" ? ["wide", [1280, 800]] : ["narrow", [800, 600]];
  for (const [style, palette] of STYLES) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await b().setWindowSize(w, h);
      const combo = `${style.toLowerCase()}-${theme}-${size}`;
      await inspect(combo);
      if (size === "wide") await checkMoneyFits(combo);
      // Default is the transparent palette: the two heads with pinned table cells below them.
      if (style === "Default" && size === "wide") {
        for (const id of ["target_allocation", "cashflow_last_year"]) await shoot(`${card(id)} .card-head`, `${combo}-head-${id}`);
      }
    }
  }
}

async function narrowestSizes() {
  // 10. Each card at its narrowest Size.
  await b().setWindowSize(1280, 800);
  await chooseStyle(b(), "Default", "transparent");
  await showDashboard();
  await customize();
  for (const id of IDS) {
    const size = await b().$(`${card(id)} button[aria-label^="Size of "]`);
    await size.scrollIntoView({ block: "center" });
    await chooseMenuOption(size, { value: String(CARDS[id][2]) });
    await until(() => exists(`${card(id)}[data-card-width="${CARDS[id][2]}"]`), `${id} should take ${CARDS[id][2]} of 12`);
  }
  await done();
  await showDashboard();
  assert.ok(await exists(`${card("money_put_in")} table.ledger`), "the narrow Accumulation card is in Full detail");
  // A window under 1180px would draw every card full width whatever its Size.
  for (const id of IDS) {
    const share = await b().execute((s) => {
      const el = document.querySelector(s);
      return el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width;
    }, card(id));
    assert.ok(share < CARDS[id][2] / 12 + 0.05, `${id}: should be ${CARDS[id][2]} of 12 wide, got ${share.toFixed(2)} of the grid`);
  }
  for (const [style, palette] of STYLES) {
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of MODES) {
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await inspect(`${style.toLowerCase()}-${theme}-min`);
    }
  }
}

if (failures.length) {
  console.error(`\n${failures.length} layout problem(s) in the Investments cards:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(SHARD === "behaviour"
  ? "FEATURE 441 PASSED (behaviour): the seven Investments cards add from Add widget, equal the Investments page before and after adding and repricing a holding and after a restart, agree with the Investments tile and open their tabs; a pinned card opens the last account."
  : `FEATURE 441 PASSED (${SHARD} screens): the seven Investments cards lay out cleanly in three styles, light and dark, ${{ wide: "at 1280x800", narrow: "at 800x600", min: "at each card's narrowest Size" }[SHARD]}. Screenshots: ${shots}`);
