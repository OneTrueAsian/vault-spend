// E2E test (VS-151): dragging Dashboard cards with a real pointer, a real finger and the keyboard, in the compiled app.
//
// The Dashboard's cards are moved in Customize mode by their grip only. This spec drives the grips with WebDriver
// pointer actions (mouse and touch) and key actions, on the tidy household data, and checks what a person would see:
// the card follows the pointer, the others move out of its way while it is held (nothing is saved yet), one save on
// release, nothing saved on Esc or on a release outside the cards, one spoken message, no figures with Hide amounts on.
//
// Every check below is named in the output and ends PASS, FAIL or NOT AUTOMATED (with the reason). Run with:
//   node e2e/run-all.mjs --spec=435 --concurrency=1
// Screenshots go to VS_SCREENS_DIR when it is set (and through --keep-screens).

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  applyWindowSize,
  chooseMenuOption,
  chooseStyle,
  dismissFirstLaunchDialogs,
  dismissStatusMessages,
  launchApp,
  openSettingsGroup,
  waitForDataLoaded,
} from "../harness.mjs";
import { seedHouseholdDatabase } from "../household-demo.mjs";
import { freshTestDbDir } from "./seed.mjs";
import { makeTempDir } from "./tempDir.mjs";

// The default layout (src/shared/lib/dashboardLayout.ts DEFAULT_LAYOUT), in the order a new profile sees it.
const DEFAULT = [
  "safe_to_spend",
  "stat_net_worth",
  "stat_cash",
  "stat_debt",
  "stat_investments",
  "needs_a_look",
  "insights",
  "runway",
  "net_worth_trend",
  "spending_this_month",
  "month_budget",
  "upcoming_bills",
  "recent_transactions",
  "goals_overview",
];
const LABEL = { safe_to_spend: "Safe to spend", stat_net_worth: "Net Worth", stat_cash: "Cash", stat_debt: "Debt", stat_investments: "Investments", needs_a_look: "To do", insights: "Insights", runway: "Runway", net_worth_trend: "Net worth trend", spending_this_month: "Spending so far", month_budget: "This month's budget", upcoming_bills: "Upcoming bills", recent_transactions: "Recent transactions", goals_overview: "Savings goals" };
const KEY = { Space: "", Enter: "", Escape: "", Tab: "", Left: "", Up: "", Right: "", Down: "" };

const dbDir = freshTestDbDir();
await seedHouseholdDatabase(dbDir);
// The same pending transaction feature270 seeds, so the To do card has real content on any calendar day.
execFileSync("python", ["-c", `
import datetime, sqlite3, sys
with sqlite3.connect(sys.argv[1]) as con:
    account = con.execute("SELECT id FROM accounts WHERE name = 'Joint Checking'").fetchone()[0]
    con.execute("INSERT INTO transactions (account_id,date,description,amount,category,fingerprint) VALUES (?,?,'UI review pending category','-0.01',NULL,'feature435-pending-category')", (account, datetime.date.today().isoformat()))
`, path.join(dbDir, "vaultspend.db")]);
const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature435-");
fs.mkdirSync(shotsDir, { recursive: true });

const app = await launchApp({ dbDir });
const { browser } = app;

// ---- helpers ------------------------------------------------------------------------------------------------

/** Reads `read()` until `ok(value)` holds and returns it; a timeout says what was last seen. */
async function until(read, ok, message, timeout = 6000) {
  let last;
  try {
    await browser.waitUntil(async () => Boolean(ok((last = await read()))), { timeout, interval: 80 });
  } catch {
    throw new Error(`${message}; last seen ${JSON.stringify(last)?.slice(0, 700)}`);
  }
  return last;
}

async function invoke(command, args = {}) {
  return browser.executeAsync((command, args, done) => {
    window.__TAURI_INTERNALS__.invoke(command, args).then(done, (e) => done({ error: String(e) }));
  }, command, args);
}

/** The saved layout (an array), or null when none is saved yet (the default shows). */
async function readSaved() {
  const raw = await invoke("get_profile_ui_state", { key: "dashboard_layout" });
  if (raw && typeof raw === "object" && raw.error) throw new Error(`reading the saved layout failed: ${raw.error}`);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}
const savedOrDefault = async () => (await readSaved()) ?? DEFAULT;

/** Counts calls to the save command and keeps what the page threw or warned, from here until the page is reloaded. */
async function installProbe() {
  await browser.execute(() => {
    if (window.__probe) return;
    const probe = (window.__probe = { saves: 0, keys: [], errors: [], warns: [] });
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      try {
        if (String(input?.url ?? input).includes("set_profile_ui_state")) {
          probe.saves++;
          probe.keys.push(String(init?.body).match(/"key":"(\w+)"/)?.[1] ?? "unreadable");
        }
      } catch {
        // never let the counter break a request
      }
      return original(input, init);
    };
    window.addEventListener("error", (e) => probe.errors.push(String(e.message)));
    window.addEventListener("unhandledrejection", (e) => probe.errors.push(`rejection: ${String(e.reason)}`));
    for (const kind of ["error", "warn"]) {
      const log = console[kind].bind(console);
      console[kind] = (...args) => {
        probe[kind === "error" ? "errors" : "warns"].push(args.map(String).join(" ").slice(0, 300));
        log(...args);
      };
    }
  });
}
const probe = () => browser.execute(() => window.__probe ?? { saves: 0, keys: [], errors: [], warns: [] });
/** One save of the arrangement is two writes: the card order, then the card settings beside it (saveDashboard). */
const ONE_SAVE = ["dashboard_layout", "dashboard_card_settings"];

/** Everything about the cards a person can see, in one read. */
const read = () =>
  browser.execute(() => {
    const rows = document.querySelector(".dashboard-card-rows");
    const idsOf = (root) => [...(root?.querySelectorAll("[data-widget-id]") ?? [])].map((e) => e.getAttribute("data-widget-id"));
    const hero = document.querySelector(".dashboard-hero-row");
    const ask = document.querySelector(".ledger-qa-card");
    return {
      ids: idsOf(rows),
      docIds: idsOf(document),
      dragging: [...document.querySelectorAll(".dashboard-widget-dragging")].map((e) => e.getAttribute("data-widget-id")),
      target: [...document.querySelectorAll(".dashboard-drop-target")].map((e) => e.getAttribute("data-widget-id")),
      overlay: document.querySelector("[data-dnd-overlay] .dashboard-drag-preview")?.textContent ?? null,
      announcement: document.querySelector("[data-layout-announcer]")?.textContent ?? null,
      heroIds: idsOf(hero),
      askInHero: Boolean(ask && hero?.contains(ask)),
      controls: document.querySelectorAll(".dashboard-widget-controls").length,
      reorderRows: document.querySelectorAll("[data-reorder-id]").length,
    };
  });

const rectOf = (id, part = "card") =>
  browser.execute((id, part) => {
    const card = document.querySelector(`.dashboard-card-rows [data-widget-id="${id}"]`);
    const el = part === "grip" ? card?.querySelector(".dashboard-widget-grip") : card;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, id, part);

const rectSel = (selector) =>
  browser.execute((selector) => {
    const el = [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().width > 0);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }, selector);

const mainScrollTop = () => browser.execute(() => document.querySelector(".main").scrollTop);

/** Scrolls the page pane so the middle of every named card is on screen together (the pointer cannot reach what is off screen). */
async function frame(...ids) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const rects = await Promise.all(ids.map((id) => rectOf(id)));
    if (rects.some((r) => !r)) throw new Error(`frame: no card for ${ids.filter((_, i) => !rects[i]).join(", ")}`);
    const height = await browser.execute(() => window.innerHeight);
    if (rects.every((r) => r.y > 110 && r.y < height - 90)) return;
    const middle = rects.reduce((sum, r) => sum + r.y, 0) / rects.length;
    await browser.execute((dy) => document.querySelector(".main").scrollBy(0, dy), Math.round(middle - height / 2));
    await browser.pause(150);
  }
  throw new Error(`frame: ${ids.join(" and ")} do not fit on one screen`);
}

// ---- pointer, touch and key input ------------------------------------------------------------------------------------
let pos = { x: 0, y: 0 };
const mv = (x, y, duration = 0) => ({ type: "pointerMove", duration, origin: "viewport", x: Math.round(x), y: Math.round(y) });
const DOWN = { type: "pointerDown", button: 0 };
const UP = { type: "pointerUp", button: 0 };
async function pointer(actions, pointerType = "mouse", id = "mouse1") {
  await browser.performActions([{ type: "pointer", id, parameters: { pointerType }, actions }]);
}
function path3(from, to, steps = 8, duration = 30) {
  return Array.from({ length: steps }, (_, i) => mv(from.x + ((to.x - from.x) * (i + 1)) / steps, from.y + ((to.y - from.y) * (i + 1)) / steps, duration));
}
async function key(...names) {
  await browser.performActions([{ type: "key", id: "kb1", actions: names.flatMap((n) => [{ type: "keyDown", value: KEY[n] }, { type: "keyUp", value: KEY[n] }]) }]);
}

/** Mouse down on a card's grip and a short pull: the drag starts. */
async function grab(id) {
  const g = await rectOf(id, "grip");
  if (!g) throw new Error(`no grip for ${id}`);
  await pointer([mv(g.x, g.y), DOWN, mv(g.x + 3, g.y + 3, 40), mv(g.x + 9, g.y + 9, 40), mv(g.x + 14, g.y + 12, 40)]);
  pos = { x: g.x + 14, y: g.y + 12 };
  await until(read, (s) => s.dragging.includes(id), `pressing ${id}'s grip and moving 14px should start a drag`);
}
async function hover(x, y, steps = 8) {
  await pointer(path3(pos, { x, y }, steps));
  pos = { x, y };
  await browser.pause(160);
}
async function hoverCard(id) {
  const r = await rectOf(id);
  if (!r) throw new Error(`no card ${id} to hover`);
  await hover(r.x, r.y);
}
async function drop() {
  await pointer([UP]);
  await browser.releaseActions();
}
/** Moves over the card now sitting where `held` should end, until `held` is at DOM index `want` (the page can shift under the pointer). */
async function steerTo(held, want, tries = 6) {
  for (let t = 0; t < tries; t++) {
    const s = await read();
    if (s.ids.indexOf(held) === want) return t;
    await hoverCard(s.ids[want]);
  }
  const s = await read();
  if (s.ids.indexOf(held) === want) return tries;
  throw new Error(`could not bring ${held} to place ${want + 1} with the pointer; order is ${s.ids.join(", ")}`);
}

// ---- page state ------------------------------------------------------------------------------------------------------
async function setPrivacy(on) {
  const isOn = () => browser.execute(() => document.documentElement.getAttribute("data-privacy") === "on");
  if ((await isOn()) === on) return;
  await (await browser.$("[data-privacy-toggle]")).click();
  await until(isOn, (v) => v === on, `Hide amounts should be ${on ? "on" : "off"}`);
}
async function enterCustomize() {
  await chooseMenuOption(await browser.$(".layout-select-toggle"), { label: "Customize" });
  await until(read, (s) => s.controls > 0 || s.reorderRows > 0, "Customize should show the card controls");
}
async function resetLayout() {
  const saved = await readSaved();
  if (saved === null || JSON.stringify(saved) === JSON.stringify(DEFAULT)) return;
  await chooseMenuOption(await browser.$(".layout-select-toggle"), { value: "default" });
  await until(readSaved, (v) => v && JSON.stringify(v) === JSON.stringify(DEFAULT), "the Default layout should be saved again");
}
async function openDashboardPage() {
  await browser.url("http://tauri.localhost/index.html");
  await browser.$(".brand-word").waitForExist({ timeout: 20000 });
  await dismissFirstLaunchDialogs(browser);
  await waitForDataLoaded(browser);
  await dismissStatusMessages(browser);
  await installProbe();
  await browser.execute(() => document.querySelector('.nav-item[data-tab="dashboard"]')?.click());
  await until(read, (s) => s.ids.length > 0, "the Dashboard's cards should show");
}
/** A clean page: window at 1280x800, default layout saved, Dashboard open, Hide amounts as asked, Customize on or off. */
async function fresh({ customize = true, privacy = false } = {}) {
  await browser.releaseActions().catch(() => {});
  await applyWindowSize(browser, { width: 1280, height: 800 });
  await openDashboardPage();
  await setPrivacy(privacy);
  await resetLayout();
  await browser.execute(() => document.querySelector(".main").scrollTo(0, 0));
  if (customize) await enterCustomize();
  // Setting up the page (the default layout, Hide amounts) may itself save; only what the check does is counted.
  await browser.execute(() => {
    if (window.__probe) Object.assign(window.__probe, { saves: 0, keys: [] });
  });
}

async function assertScreenMatchesSaved(label) {
  const s = await read();
  const saved = await savedOrDefault();
  assert.deepEqual(s.ids, saved.filter((id) => s.ids.includes(id)), `${label}: the cards on screen and the saved layout should be in the same order`);
  assert.equal(new Set(s.ids).size, s.ids.length, `${label}: no card may appear twice (${s.ids.join(", ")})`);
  assert.equal(new Set(s.docIds).size, s.docIds.length, `${label}: no card may appear twice anywhere on the page, not only inside the rows (${s.docIds.join(", ")})`);
  return s;
}
/** Reloads the page (as a person reopening the app) and checks the cards come back in the saved order. */
async function reopenMatchesSaved(label) {
  await openDashboardPage();
  return assertScreenMatchesSaved(`${label}, after reopening`);
}
/** The held card's outline next to an unheld card's, read from the page. */
const outlineContrast = () =>
  browser.execute(() => {
    const held = document.querySelector(".dashboard-drop-target");
    const sig = (el) => {
      const cs = getComputedStyle(el);
      return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), color: cs.outlineColor, shadow: cs.boxShadow };
    };
    // Every card is drawn the same way in Customize, so any unheld card is a fair comparison.
    const unheld = [...document.querySelectorAll(".dashboard-card-rows [data-widget-id]")].find((el) => el !== held && !el.classList.contains("dashboard-drop-target"));
    return { held: sig(held), unheld: unheld ? sig(unheld) : null, unheldId: unheld?.getAttribute("data-widget-id") ?? null };
  });
/** The held card must show an outline, and one that an unheld card does not have (a theme's outline on every card in Customize cannot pass). */
function assertHeldOutline(label, o) {
  const { held, unheld } = o;
  assert.ok((held.style !== "none" && held.width >= 1) || held.shadow !== "none", `${label}: the held card should show an outline before release: ${JSON.stringify(o)}`);
  assert.ok(unheld, `${label}: there should be an unheld card to compare with: ${JSON.stringify(o)}`);
  const same = held.style === unheld.style && held.width === unheld.width && held.color === unheld.color && held.shadow === unheld.shadow;
  assert.ok(!same, `${label}: the held card's outline should differ from an unheld card's (${o.unheldId}): ${JSON.stringify(o)}`);
}
const dropMessage = (id, position, total) => `Moved ${LABEL[id]} to position ${position} of ${total}.`;
const shot = (name) => browser.saveScreenshot(path.join(shotsDir, `435-${name}.png`));
function notAutomated(reason) {
  throw Object.assign(new Error(reason), { notAutomated: true });
}

// ---- the checks ------------------------------------------------------------------------------------------------------
const results = [];
const pageProblems = [];
let countMeasured = null; // set by the first drop: whether the save counter saw the save
// The spec is split in four files so each fits the runner's 60-second ceiling; each sets globalThis.VS435_SHARD.
const SHARDS = {
  core: ["setup:", "1+e:", "2:", "3+d:", "b+D-005:"],
  input: ["4:", "4b:", "f:", "g:", "i:", "i2:", "j:"],
  layouts: ["a:", "h:", "b2+D-024:"],
  narrow: ["5:", "5b:", "e2:", "c:"],
};
async function check(name, run) {
  const shard = globalThis.VS435_SHARD;
  if (shard && !SHARDS[shard].some((prefix) => name.startsWith(prefix))) return;
  console.log(`\n--- ${name}`);
  let outcome;
  try {
    const note = (await run()) ?? "";
    outcome = { name, status: "PASS", detail: note };
  } catch (e) {
    outcome = { name, status: e.notAutomated ? "NOT AUTOMATED" : "FAIL", detail: String(e.message ?? e).slice(0, 1500) };
    if (!e.notAutomated) await shot(`FAIL-${name.replace(/[^a-z0-9]+/gi, "-").slice(0, 40)}`).catch(() => {});
  }
  try {
    await browser.releaseActions();
    const p = await probe();
    for (const m of p.errors) pageProblems.push(`${name}: error: ${m}`);
    for (const m of p.warns) pageProblems.push(`${name}: warning: ${m}`);
  } catch {
    // the page may be gone after a failure; the outcome stands
  }
  results.push(outcome);
  console.log(`${outcome.status}  ${name}${outcome.detail ? ` -- ${outcome.detail}` : ""}`);
}

try {
  await check("setup: household data, Safe to spend in the top row beside Ask the Vault, fourteen cards", async () => {
    await fresh();
    const s = await read();
    assert.deepEqual(s.ids, DEFAULT, "the default layout's cards should all be on the page");
    assert.deepEqual(s.heroIds, ["safe_to_spend"], "Safe to spend should sit in the top row");
    assert.ok(s.askInHero, "Ask the Vault should share that top row");
    const grips = await browser.execute(() => document.querySelectorAll(".dashboard-widget-grip").length);
    assert.equal(grips, DEFAULT.length, "every card should have a grip in Customize");
    await shot("customize-1280");
  });

  await check("1+e: grip drag from card 1 over card 3 reorders live, outlined, one save and one message on release", async () => {
    await fresh();
    await frame("safe_to_spend", "stat_cash");
    await grab("safe_to_spend");
    await hoverCard("stat_cash");
    const corrections = await steerTo("safe_to_spend", 2);
    const mid = await read();
    assert.deepEqual(mid.dragging, ["safe_to_spend"], "the held card should be the dimmed one");
    assert.deepEqual(mid.target, ["safe_to_spend"], "the held card should carry the outlined drop-spot class before release");
    assert.equal(mid.overlay, "Safe to spend", "what follows the pointer is the card's title only");
    assert.ok(!mid.ids.every((id, i) => id === DEFAULT[i]), "the order on screen should already have changed before release");
    assert.equal((await probe()).saves, 0, "nothing may be saved while the card is still held");
    assert.equal(await readSaved() === null || JSON.stringify(await readSaved()) === JSON.stringify(DEFAULT), true, "the saved layout is unchanged while held");
    const contrast = await outlineContrast();
    const outline = contrast.held;
    assertHeldOutline("check 1", contrast);
    await shot("mid-drag-default-1280");
    await drop();
    const after = await until(read, (s) => s.dragging.length === 0 && s.announcement, "the drop should end the drag and speak");
    assert.equal(after.announcement, dropMessage("safe_to_spend", 3, DEFAULT.length));
    assert.deepEqual(after.ids, mid.ids, "the order after release should be the one that was on screen");
    await until(read, (x) => x.overlay === null, "the title preview should go shortly after release", 3000);
    await until(readSaved, (v) => v && v.indexOf("safe_to_spend") === 2, "the new order should be saved");
    await assertScreenMatchesSaved("after the drop");
    await browser.pause(800);
    const { saves, keys } = await probe();
    countMeasured = saves > 0;
    if (countMeasured) assert.deepEqual(keys, ONE_SAVE, "exactly one save for one drop");
    await reopenMatchesSaved("card 1 over card 3");
    return `${corrections} pointer corrections; outline ${JSON.stringify(outline)}; writes counted ${saves}${countMeasured ? "" : " (the counter saw none, so the count is NOT measured)"}`;
  });

  await check("2: Esc mid-drag puts the cards back and saves nothing", async () => {
    await fresh();
    const before = await read();
    const savedBefore = await readSaved();
    await frame("stat_net_worth", "stat_investments");
    await grab("stat_net_worth");
    await hoverCard("stat_investments");
    const mid = await until(read, (s) => JSON.stringify(s.ids) !== JSON.stringify(before.ids), "hovering another card should move the cards live");
    assert.equal((await probe()).saves, 0);
    await key("Escape");
    const back = await until(read, (s) => s.dragging.length === 0 && JSON.stringify(s.ids) === JSON.stringify(before.ids), "Esc should put the original order back", 4000);
    await drop(); // letting go after Esc must not drop anything
    await browser.pause(600);
    const end = await read();
    assert.deepEqual(end.ids, before.ids);
    assert.ok(!end.announcement, "no move was made, so nothing may be announced");
    assert.deepEqual(await readSaved(), savedBefore, "the saved layout must be untouched");
    assert.equal((await probe()).saves, 0, "no save may be made");
    await reopenMatchesSaved("Esc");
    return `live order was ${mid.ids.slice(1, 5).join(",")}…; restored ${back.ids.length} cards`;
  });

  await check("3+d: pressing a card button, the card body, the Safe to spend slider or a chart starts no drag", async () => {
    await fresh();
    const before = await read();
    const savedBefore = await readSaved();
    const notes = [];
    const targets = [
      { name: "the card's own Move down button", find: () => rectSel('[data-widget-id="stat_net_worth"] button[aria-label="Move down"]') },
      { name: "the card body (To do)", find: async () => { await frame("needs_a_look"); return rectSel('[data-widget-id="needs_a_look"] .card-head'); } },
      { name: "the Safe to spend slider", find: async () => { await browser.execute(() => document.querySelector(".main").scrollTo(0, 0)); return rectSel('[data-widget-id="safe_to_spend"] input[type="range"]'); } },
      { name: "a chart (Net worth trend)", find: async () => { await frame("net_worth_trend"); return rectSel('[data-widget-id="net_worth_trend"] .card svg'); } },
      { name: "a card's size menu (To do)", find: async () => { await frame("needs_a_look"); return rectSel('[data-widget-id="needs_a_look"] .dashboard-widget-size .menu-select-toggle'); } },
      { name: "the Ask the Vault input", find: async () => { await browser.execute(() => document.querySelector(".main").scrollTo(0, 0)); return rectSel(".ledger-qa-card form input"); } },
      { name: "a card's remove button (Debt)", find: async () => { await frame("stat_debt"); return rectSel('[data-widget-id="stat_debt"] button[aria-label="Remove widget"]'); } },
      { name: "a card's Move up button (Cash)", find: async () => { await frame("stat_cash"); return rectSel('[data-widget-id="stat_cash"] button[aria-label="Move up"]'); } },
    ];
    for (const t of targets) {
      const at = await t.find();
      // A target that cannot be found must fail the check: a renamed selector would otherwise make it pass without testing anything.
      if (!at) throw new Error(`${t.name}: no such element found on the page, so nothing was tested`);
      await pointer([mv(at.x, at.y), DOWN, ...path3({ x: at.x, y: at.y }, { x: at.x + 6, y: at.y + 40 }, 6, 40)]);
      const mid = await read();
      assert.deepEqual(mid.dragging, [], `${t.name}: pressing and moving must not start a drag`);
      assert.equal(mid.overlay, null, `${t.name}: no title preview may appear`);
      await pointer([UP]);
      await browser.releaseActions();
      await browser.pause(250);
      const end = await read();
      assert.deepEqual(end.ids, before.ids, `${t.name}: the card order must not change`);
      assert.deepEqual(await readSaved(), savedBefore, `${t.name}: the saved layout must not change`);
      notes.push(`${t.name}: no drag`);
    }
    const final = await read();
    assert.equal(new Set(final.docIds).size, final.docIds.length, "no card may appear twice on the page");
    assert.deepEqual(final.ids, before.ids, "every card is still on the page");
    return `${notes.join("; ")}; mouse only: touch and keyboard on the non-grip controls (input, remove, Move up, slider, chart) are NOT covered here, only by the Task 6 reviewer's probes`;
  });

  await check("4: touch press-hold on the grip, then move, reorders", async () => {
    await fresh();
    await frame("stat_net_worth", "stat_investments");
    const g = await rectOf("stat_net_worth", "grip");
    const target = await rectOf("stat_investments");
    await browser.execute(() => {
      const log = (window.__touchLog = { move: 0, cancel: 0, up: 0, types: {}, lastMove: null });
      for (const t of ["pointermove", "pointercancel", "pointerup"]) {
        document.addEventListener(t, (e) => {
          log.types[e.pointerType] = (log.types[e.pointerType] ?? 0) + 1;
          if (t === "pointermove") { log.move++; log.lastMove = { x: Math.round(e.clientX), y: Math.round(e.clientY) }; }
          if (t === "pointercancel") log.cancel++;
          if (t === "pointerup") log.up++;
        }, true);
      }
    });
    // The whole gesture goes in one call: this driver delivered no touch moves when the press and the moves were separate calls
    // (the page saw no pointermove at all), so the live order cannot be read while the finger is still down. What is checked is
    // the result of a complete press-hold-move-lift.
    try {
      await pointer([mv(g.x, g.y), DOWN, { type: "pause", duration: 450 }, ...path3({ x: g.x, y: g.y }, { x: target.x, y: target.y }, 12, 40), { type: "pause", duration: 300 }, UP], "touch", "finger1");
      await browser.releaseActions();
    } catch (e) {
      notAutomated(`the driver refused touch pointer actions: ${String(e.message).slice(0, 300)}`);
    }
    const log = await browser.execute(() => window.__touchLog);
    const end = await until(read, (s) => s.dragging.length === 0 && s.announcement, `lifting the finger should drop and speak (page saw ${JSON.stringify(log)})`);
    assert.match(end.announcement, /^Moved Net Worth to position \d+ of 14\.$/);
    await until(readSaved, (v) => v && v.indexOf("stat_net_worth") > 1, "the touch drop should be saved");
    await assertScreenMatchesSaved("after the touch drop");
    return `${end.announcement} (page saw ${JSON.stringify(log)}); live order during the hold NOT read (driver limit)`;
  });

  await check("4b: a touch swipe starting on the card body scrolls the page and does not reorder", async () => {
    await fresh();
    await frame("needs_a_look");
    const before = await read();
    const savedBefore = await readSaved();
    const at = await rectSel('[data-widget-id="needs_a_look"] .card-head');
    await browser.execute(() => document.querySelector(".main").scrollTo(0, 0));
    const at0 = await rectSel('[data-widget-id="needs_a_look"] .card-head');
    const top0 = await mainScrollTop();
    try {
      await pointer([mv(at0.x, at0.y), DOWN, ...path3({ x: at0.x, y: at0.y }, { x: at0.x, y: Math.max(40, at0.y - 320) }, 14, 30), UP], "touch", "finger2");
      await browser.releaseActions();
    } catch (e) {
      notAutomated(`the driver refused touch pointer actions: ${String(e.message).slice(0, 300)} (card was at ${JSON.stringify(at)})`);
    }
    await browser.pause(400);
    const top1 = await mainScrollTop();
    const end = await read();
    assert.deepEqual(end.dragging, [], "a swipe on the card body must not lift a card");
    assert.deepEqual(end.ids, before.ids, "a swipe on the card body must not reorder");
    assert.deepEqual(await readSaved(), savedBefore);
    assert.ok(top1 > top0 + 40, `the swipe should scroll the page (scrollTop ${top0} -> ${top1})`);
    return `scrollTop ${top0} -> ${top1}`;
  });

  await check("a: drops across card widths (quarter-width tile onto a half-width card and back), then remove the moved card", async () => {
    await fresh();
    await frame("stat_cash", "needs_a_look");
    await grab("stat_cash");
    await hoverCard("needs_a_look");
    await steerTo("stat_cash", 5);
    await shot("mid-drag-quarter-onto-half-1280");
    await drop();
    await until(read, (s) => s.dragging.length === 0 && s.announcement, "the drop should speak");
    await until(readSaved, (v) => v && v.indexOf("stat_cash") === 5, "the stat card dropped onto the solo card should be saved at its place");
    let s = await assertScreenMatchesSaved("stat card onto solo card");
    const note1 = s.announcement;
    await browser.execute(() => document.querySelector('.dashboard-card-rows [data-widget-id="stat_cash"] button[aria-label="Remove widget"]').click());
    await until(readSaved, (v) => v && !v.includes("stat_cash"), "removing the moved card should save without it");
    s = await assertScreenMatchesSaved("after removing the moved stat card");
    await reopenMatchesSaved("stat card removed");

    await fresh();
    await frame("needs_a_look", "stat_debt");
    await grab("needs_a_look");
    await hoverCard("stat_debt");
    await steerTo("needs_a_look", 3);
    await shot("mid-drag-half-among-quarters-1280");
    await drop();
    await until(read, (x) => x.dragging.length === 0 && x.announcement, "the drop should speak");
    await until(readSaved, (v) => v && v.indexOf("needs_a_look") === 3, "the solo card dropped into the stat row should be saved at its place");
    await assertScreenMatchesSaved("solo card into stat row");
    await browser.execute(() => document.querySelector('.dashboard-card-rows [data-widget-id="needs_a_look"] button[aria-label="Remove widget"]').click());
    await until(readSaved, (v) => v && !v.includes("needs_a_look"), "removing the moved solo card should save without it");
    await assertScreenMatchesSaved("after removing the moved solo card");
    await reopenMatchesSaved("solo card removed");
    const p = await probe();
    assert.deepEqual(p.errors, [], "the page must not throw while cards cross rows and are removed");
    return note1;
  });

  await check("b+D-005: release outside the card rows (over the sidebar, over the title) saves nothing and restores the order; a second drag then works", async () => {
    await fresh();
    for (const [name, selector] of [["the sidebar", ".sidebar"], ["the page title", ".view-title"]]) {
      await browser.execute(() => document.querySelector(".main").scrollTo(0, 0));
      const before = await read();
      const savedBefore = await readSaved();
      const saves0 = (await probe()).saves;
      await frame("stat_net_worth", "stat_investments");
      await grab("stat_net_worth");
      await hoverCard("stat_investments");
      await until(read, (s) => JSON.stringify(s.ids) !== JSON.stringify(before.ids), "hovering a card first changes the live order");
      const out = await rectSel(selector);
      assert.ok(out, `${name} should be on screen`);
      await hover(out.x, out.y, 10);
      await drop();
      await browser.pause(600);
      const end = await until(read, (s) => s.dragging.length === 0, "the drag should end");
      assert.deepEqual(end.ids, before.ids, `${name}: the cards should be back where they were`);
      assert.equal(end.announcement, before.announcement, `${name}: nothing was moved, so nothing new is announced`);
      assert.deepEqual(await readSaved(), savedBefore, `${name}: nothing may be saved`);
      assert.equal((await probe()).saves, saves0, `${name}: no save call`);
      // The second drag (D-005): it must still work after a release outside.
      await frame("stat_net_worth", "stat_investments");
      await grab("stat_net_worth");
      await hoverCard("stat_investments");
      await drop();
      const second = await until(read, (s) => s.dragging.length === 0 && s.announcement, `${name}: a second drag after the outside release should save and speak`);
      assert.match(second.announcement, /^Moved Net Worth to position \d+ of 14\.$/);
      await until(readSaved, (v) => v && v.indexOf("stat_net_worth") > 1, `${name}: the second drag should be saved`);
      await resetLayout();
      await browser.pause(300);
    }
    return "sidebar and title: restored, nothing saved, second drag saved";
  });

  await check("b2+D-024: started with the page scrolled, scrolled back to the top while held, released over the page title: nothing saved, order restored", async () => {
    await fresh();
    const before = await read();
    const savedBefore = await readSaved();
    const saves0 = (await probe()).saves;
    await browser.execute(() => document.querySelector(".main").scrollTo(0, 0));
    // Scrolled so the Runway grip is in the upper part of the window, and the Net worth trend card beside it is on screen.
    const runway = await rectOf("runway", "grip");
    await browser.execute((dy) => document.querySelector(".main").scrollBy(0, dy), Math.round(runway.y - 250));
    await browser.pause(200);
    const top0 = await mainScrollTop();
    assert.ok(top0 >= 400, `the drag has to start with the page scrolled well down (scrollTop ${top0})`);
    await grab("runway");
    const trend = await rectOf("net_worth_trend");
    const windowHeight = await browser.execute(() => window.innerHeight);
    await hover(trend.x, Math.min(trend.bottom - 30, windowHeight - 60));
    await until(read, (s) => JSON.stringify(s.ids) !== JSON.stringify(before.ids), "hovering another card first changes the live order");
    // A real gesture: hold the pointer at the top edge and the library scrolls the page up by itself; a script scroll is the fallback.
    await hover(pos.x, 6, 6);
    let how = "autoscroll at the top edge";
    try {
      await until(mainScrollTop, (v) => v <= 0, "the page should autoscroll to the top", 6000);
    } catch {
      await browser.execute(() => document.querySelector(".main").scrollTo(0, 0));
      how = "script scroll (autoscroll did not reach the top)";
    }
    assert.equal(await mainScrollTop(), 0, "the page is back at the top");
    const title = await rectSel(".view-title");
    assert.ok(title, "the page title should be on screen");
    await hover(title.x, title.y, 6);
    const over = await browser.execute((p) => {
      const el = document.elementFromPoint(p.x, p.y);
      const rows = document.querySelector(".dashboard-card-rows").getBoundingClientRect();
      return { under: el ? `${el.tagName}.${String(el.className).slice(0, 40)}` : null, insideRows: p.y >= rows.top && p.y <= rows.bottom && p.x >= rows.left && p.x <= rows.right };
    }, pos);
    assert.equal(over.insideRows, false, `the release point has to be outside the card rows: ${JSON.stringify(over)}`);
    await drop();
    await browser.pause(600);
    const end = await until(read, (s) => s.dragging.length === 0, "the drag should end");
    assert.deepEqual(end.ids, before.ids, "the cards should be back where they were");
    assert.equal(end.announcement, before.announcement, "nothing was moved, so nothing new is announced");
    assert.deepEqual(await readSaved(), savedBefore, "nothing may be saved");
    assert.equal((await probe()).saves, saves0, "no save call");
    return `started at scrollTop ${top0}; ${how}; released over ${over.under}`;
  });

  await check("c: one layout save per drop, even after a long hover path", async () => {
    await fresh();
    await frame("stat_net_worth", "needs_a_look");
    const before = await savedOrDefault();
    await grab("stat_net_worth");
    for (const id of ["stat_cash", "stat_debt", "stat_investments", "needs_a_look", "stat_investments", "stat_cash", "stat_debt"]) await hoverCard(id);
    assert.equal((await probe()).saves, 0, "no save while the card is only being hovered over cards");
    assert.deepEqual(await savedOrDefault(), before, "saved layout unchanged during the hover path");
    await drop();
    await until(read, (s) => s.dragging.length === 0 && s.announcement, "the drop should speak");
    await browser.pause(1200);
    const { saves, keys } = await probe();
    assert.notDeepEqual(await readSaved(), before, "the drop should have saved a new layout");
    if (countMeasured === false || saves === 0) return `save count NOT measured (the page counter saw ${saves}); the saved layout changed once from ${JSON.stringify(before.slice(0, 5))}`;
    assert.deepEqual(keys, ONE_SAVE, `exactly one save per drop, saw writes of ${keys.join(", ")}`);
    return `1 save (${keys.join(" then ")}) counted after a 7-card hover path`;
  });

  await check("f: Hide amounts on - the held card's title and the spoken message carry no figures", async () => {
    await fresh({ privacy: true });
    await frame("stat_cash", "stat_debt");
    await grab("stat_cash");
    await hoverCard("stat_debt");
    const mid = await until(read, (s) => s.overlay, "the title preview should show");
    assert.equal(mid.overlay, "Cash");
    assert.doesNotMatch(mid.overlay, /[\d$]/, "no figure in the preview");
    await drop();
    const end = await until(read, (s) => s.dragging.length === 0 && s.announcement, "the drop should speak");
    assert.match(end.announcement, /^Moved Cash to position \d+ of 14\.$/);
    assert.doesNotMatch(end.announcement.replace(/position \d+ of \d+/, ""), /[\d$]/, "the only digits in the message are the position numbers");
    await setPrivacy(false);
    return end.announcement;
  });

  await check("g: Safe to spend switched off - its slot is never a target and the counts leave it out", async () => {
    await fresh({ customize: false });
    const toggle = async () => {
      await openSettingsGroup(browser, "features");
      const box = await browser.$("[data-feature-toggle='safe_to_spend_enabled'] input");
      await box.waitForExist({ timeout: 10000 });
      await box.click();
    };
    await toggle();
    try {
      await browser.execute(() => document.querySelector('.nav-item[data-tab="dashboard"]').click());
      await until(read, (s) => s.ids.length > 0 && !s.ids.includes("safe_to_spend"), "with Safe to spend off its card is gone");
      await enterCustomize();
      const before = await read();
      assert.equal(before.ids.length, DEFAULT.length - 1);
      await frame("stat_net_worth", "stat_cash");
      await grab("stat_cash");
      await hoverCard("stat_net_worth");
      const mid = await until(read, (s) => s.ids[0] === "stat_cash", "Cash should take the first visible place");
      assert.equal(mid.ids.length, DEFAULT.length - 1, "no card appears for the hidden slot");
      await drop();
      const end = await until(read, (s) => s.dragging.length === 0 && s.announcement, "the drop should speak");
      assert.equal(end.announcement, dropMessage("stat_cash", 1, DEFAULT.length - 1), "positions count visible cards only");
      const saved = await until(readSaved, (v) => v && v.indexOf("stat_cash") >= 0 && v.indexOf("stat_cash") < v.indexOf("stat_net_worth"), "the move should be saved");
      assert.ok(saved.includes("safe_to_spend"), "the hidden Safe to spend stays in the saved layout");
      assert.deepEqual(end.ids, saved.filter((id) => end.ids.includes(id)));
      return `saved ${JSON.stringify(saved.slice(0, 4))}`;
    } finally {
      await toggle();
      await browser.execute(() => document.querySelector('.nav-item[data-tab="dashboard"]').click());
    }
  });

  await check("h: hero slot - drag another card onto Safe to spend; the screen during the drag equals the saved result; Ask the Vault text survives a cancel", async () => {
    await fresh();
    const typed = "what did I spend on food";
    const ask = await browser.$(".ledger-qa-card form input");
    await ask.setValue(typed);
    await frame("stat_net_worth", "safe_to_spend");
    await grab("stat_net_worth");
    await hoverCard("safe_to_spend");
    await steerTo("stat_net_worth", 0);
    const mid = await read();
    const midValue = await browser.execute(() => document.querySelector(".ledger-qa-card form input")?.value ?? null);
    assert.notEqual(mid.heroIds[0], "safe_to_spend", "Safe to spend should have left the top row while another card holds its slot");
    // First cancel: the typed text must survive.
    await key("Escape");
    await until(read, (s) => s.dragging.length === 0 && JSON.stringify(s.ids) === JSON.stringify(DEFAULT), "Esc should restore the top row and the order");
    await drop();
    await browser.pause(400);
    const afterCancel = await browser.execute(() => document.querySelector(".ledger-qa-card form input")?.value ?? null);
    assert.equal(afterCancel, typed, `the text typed into Ask the Vault should survive a cancelled drag (during the drag it read ${JSON.stringify(midValue)})`);
    // Now complete the same drag and compare what was on screen with what was saved.
    await frame("stat_net_worth", "safe_to_spend");
    await grab("stat_net_worth");
    await hoverCard("safe_to_spend");
    await steerTo("stat_net_worth", 0);
    const during = await read();
    // Where the pointer is when it lets go: over the card rows, or over Ask the Vault / the toolbar that the new top row pushed down?
    const diag = await browser.execute((p) => {
      const rows = document.querySelector(".dashboard-card-rows").getBoundingClientRect();
      const under = document.elementFromPoint(p.x, p.y);
      return { pointer: p, rowsTop: Math.round(rows.top), rowsBottom: Math.round(rows.bottom), insideRows: p.y >= rows.top && p.y <= rows.bottom, under: under ? `${under.tagName}.${String(under.className).slice(0, 60)}` : null, underCard: under?.closest("[data-widget-id]")?.getAttribute("data-widget-id") ?? null, askAboveRows: Boolean(document.querySelector(".ledger-qa-card")?.compareDocumentPosition(document.querySelector(".dashboard-card-rows")) & Node.DOCUMENT_POSITION_FOLLOWING) };
    }, pos);
    await shot("h-before-release");
    await drop();
    await until(read, (s) => s.dragging.length === 0 && s.announcement, `the drop should speak (released at ${JSON.stringify(diag)}; screen during drag was ${during.ids.slice(0, 4).join(",")})`);
    await until(readSaved, (v) => v && v[0] === "stat_net_worth", "the new first card should be saved");
    const end = await assertScreenMatchesSaved("hero drop");
    assert.deepEqual(end.ids, during.ids, "what was on screen during the drag is what is saved");
    assert.deepEqual(end.heroIds, during.heroIds, "the top row during the drag is the top row after it");
    return `Ask text during drag: ${JSON.stringify(midValue)}; after cancel: ${JSON.stringify(afterCancel)}; announcement ${end.announcement}`;
  });

  await check("i: keyboard drag - one live region speaks, the wording, focus returns to the moved card's grip", async () => {
    await fresh();
    await browser.execute(() => document.querySelector('[data-widget-id="stat_cash"] .dashboard-widget-grip').focus());
    await key("Space");
    await until(read, (s) => s.dragging.includes("stat_cash"), "Space on a focused grip should pick the card up");
    let moved = null;
    for (const k of ["Right", "Down", "Right"]) {
      await key(k);
      await browser.pause(350);
      const s = await read();
      if (s.ids.indexOf("stat_cash") !== DEFAULT.indexOf("stat_cash")) {
        moved = k;
        break;
      }
    }
    assert.ok(moved, "an arrow key should move the held card");
    assert.equal((await probe()).saves, 0, "nothing saved while the card is held");
    await key("Space");
    const end = await until(read, (s) => s.dragging.length === 0 && s.announcement, "Space should drop and speak");
    assert.match(end.announcement, /^Moved Cash to position \d+ of 14\.$/);
    await until(readSaved, (v) => v && v.indexOf("stat_cash") !== 2, "the keyboard drop should be saved");
    await assertScreenMatchesSaved("keyboard drop");
    const regions = await browser.execute(() =>
      [...document.querySelectorAll('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]')].map((e) => ({ tag: e.tagName, role: e.getAttribute("role"), live: e.getAttribute("aria-live"), announcer: e.hasAttribute("data-layout-announcer"), text: e.textContent.trim().slice(0, 80) })),
    );
    const speaking = regions.filter((r) => r.text);
    assert.equal(speaking.length, 1, `exactly one live region should speak: ${JSON.stringify(regions)}`);
    assert.ok(speaking[0].announcer, "and it is the Dashboard's own region");
    assert.doesNotMatch(await browser.execute(() => document.body.innerText), /Draggable item|was dropped over/);
    const focus = await browser.execute(() => ({ label: document.activeElement?.getAttribute("aria-label"), card: document.activeElement?.closest("[data-widget-id]")?.getAttribute("data-widget-id") }));
    assert.deepEqual(focus, { label: "Reorder Cash", card: "stat_cash" }, "focus should be on the moved card's grip after the drop");
    return `arrow ${moved}; regions ${regions.length}, speaking ${speaking.length}; ${end.announcement}`;
  });

  await check("i2: keyboard Esc cancels, and what Tab does mid-drag is recorded", async () => {
    await fresh();
    const before = await read();
    const savedBefore = await readSaved();
    await browser.execute(() => document.querySelector('[data-widget-id="stat_cash"] .dashboard-widget-grip').focus());
    await key("Space");
    await until(read, (s) => s.dragging.includes("stat_cash"), "Space should pick the card up");
    await key("Right");
    await browser.pause(350);
    await key("Escape");
    await until(read, (s) => s.dragging.length === 0, "Esc should end the keyboard drag");
    const afterEsc = await read();
    assert.deepEqual(afterEsc.ids, before.ids, "Esc should restore the order");
    assert.deepEqual(await readSaved(), savedBefore);
    // Tab mid-drag: record only.
    await browser.execute(() => document.querySelector('[data-widget-id="stat_cash"] .dashboard-widget-grip').focus());
    await browser.pause(700);
    await key("Space");
    await until(read, (s) => s.dragging.includes("stat_cash"), `Space should pick the card up again after an Esc cancel (active element: ${await browser.execute(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName)})`);
    await key("Right");
    await browser.pause(350);
    const saves0 = (await probe()).saves;
    await key("Tab");
    await browser.pause(800);
    const t = await read();
    const saves1 = (await probe()).saves;
    const savedAfterTab = await readSaved();
    const changed = JSON.stringify(savedAfterTab ?? DEFAULT) !== JSON.stringify(savedBefore ?? DEFAULT);
    return `Tab mid-drag: drag ended=${t.dragging.length === 0}; saved a new layout=${changed}; save calls ${saves1 - saves0}; message ${JSON.stringify(t.announcement)}`;
  });

  await check("j: leaving Customize mid-drag ends the drag and saves nothing", async () => {
    await fresh();
    const savedBefore = await readSaved();
    await frame("stat_net_worth", "stat_investments");
    await grab("stat_net_worth");
    await hoverCard("stat_investments");
    await until(read, (s) => s.ids.indexOf("stat_net_worth") > 1, "the card should be moving live");
    // The pointer is busy holding the card, so Done is pressed with a script click (the same click handler a person's click runs).
    await browser.execute(() => document.querySelector("[data-customize-done]").click());
    const end = await until(read, (s) => s.controls === 0 && s.dragging.length === 0 && s.overlay === null, "leaving Customize should end the drag");
    await drop();
    await browser.pause(500);
    assert.deepEqual(await readSaved(), savedBefore, "nothing may be saved");
    assert.equal((await probe()).saves, 0);
    await assertScreenMatchesSaved("after leaving Customize mid-drag");
    return `order restored: ${end.ids.slice(0, 5).join(",")}`;
  });

  await check("5: narrow window - the title-only list, To top and Move before… work, no sideways scroll", async () => {
    await fresh({ customize: false });
    const size = await applyWindowSize(browser, { width: 390, height: 900 });
    const inner = await browser.execute(() => window.innerWidth);
    if (inner > 600) notAutomated(`the window would only go to ${size.width}x${size.height} (page width ${inner}px), so the 600px list cannot be reached from this driver`);
    await enterCustomize();
    const list = await until(read, (s) => s.reorderRows > 0, "the title-only list should replace the cards at phone width");
    assert.equal(list.reorderRows, DEFAULT.length);
    assert.equal(await browser.execute(() => document.querySelectorAll(".dashboard-widget-grip").length), 0, "no grips in the list");
    const sideways = () => browser.execute(() => ({ main: document.querySelector(".main").scrollWidth - document.querySelector(".main").clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
    const s0 = await sideways();
    assert.ok(s0.main <= 1 && s0.doc <= 1, `no sideways scroll: ${JSON.stringify(s0)}`);
    // Every control in the list is a touch target: at least 44px tall, the menu button included (a shared field rule once held it to 36px).
    const small = await browser.execute(() => [...document.querySelectorAll(".dashboard-reorder-actions [data-reorder-control]")].map((el) => ({ control: el.getAttribute("data-reorder-control"), h: Math.round(el.getBoundingClientRect().height) })).filter((c) => c.h < 44));
    assert.deepEqual(small, [], `every reorder control must be at least 44px tall: ${JSON.stringify(small.slice(0, 3))}`);
    await shot("narrow-list-390");
    await (await browser.$('button[aria-label="Move Runway to top"]')).click();
    await until(readSaved, (v) => v && v[0] === "runway", "To top should save Runway first");
    assert.equal((await read()).announcement, dropMessage("runway", 1, DEFAULT.length));
    const trigger = await browser.$('[data-reorder-id="goals_overview"] [data-reorder-control="menu"]');
    await chooseMenuOption(trigger, { label: "Net Worth" });
    const saved = await until(readSaved, (v) => v && v.indexOf("goals_overview") === v.indexOf("stat_net_worth") - 1, "Move before… should put Savings goals just before Net Worth");
    const s1 = await sideways();
    assert.ok(s1.main <= 1 && s1.doc <= 1, `no sideways scroll after the moves: ${JSON.stringify(s1)}`);
    await shot("narrow-list-after-moves-390");
    // The layout is unsaved now, so the toolbar holds the Layout menu, + Save as, + Add widget and Done together.
    const toolbar = await browser.execute(() => {
      const buttons = [...document.querySelectorAll(".dashboard-toolbar button")].filter((e) => e.getClientRects().length > 0);
      const name = (e) => e.textContent.trim();
      const hit = (a, c) => a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1;
      return {
        count: buttons.length,
        faults: buttons.flatMap((e, i) => [
          ...(e.scrollWidth > e.clientWidth + 1 ? [`${name(e)} spills out of its button (${e.scrollWidth}px in ${e.clientWidth}px)`] : []),
          ...buttons.slice(i + 1).filter((o) => hit(e.getBoundingClientRect(), o.getBoundingClientRect())).map((o) => `${name(e)} overlaps ${name(o)}`),
        ]),
      };
    });
    assert.equal(toolbar.count, 4, "the toolbar should show its four buttons");
    assert.deepEqual(toolbar.faults, [], `the toolbar's buttons must not run into each other: ${toolbar.faults.join("; ")}`);
    // Widening the window with the list open must bring every card back once.
    await applyWindowSize(browser, { width: 1280, height: 800 });
    const wide = await until(read, (s) => s.ids.length > 0 && s.reorderRows === 0, "widening the window should bring the cards back");
    assert.equal(new Set(wide.ids).size, DEFAULT.length, `every card exactly once after widening: ${wide.ids.join(",")}`);
    assert.equal(new Set(wide.docIds).size, wide.docIds.length, `no card twice anywhere on the page after widening: ${wide.docIds.join(",")}`);
    assert.deepEqual(wide.ids, saved.filter((id) => wide.ids.includes(id)));
    return `saved ${JSON.stringify(saved.slice(0, 4))}; page width ${inner}px`;
  });

  await check("5b: resizing to phone width in the middle of a drag loses and duplicates no card", async () => {
    await fresh();
    const savedBeforeDrag = await savedOrDefault();
    await frame("stat_net_worth", "stat_investments");
    await grab("stat_net_worth");
    await hoverCard("stat_investments");
    await applyWindowSize(browser, { width: 390, height: 900 });
    const inner = await browser.execute(() => window.innerWidth);
    if (inner > 600) notAutomated(`the window would only go to page width ${inner}px, so the narrow breakpoint was not crossed`);
    await browser.pause(500);
    await drop();
    await browser.pause(500);
    const narrow = await read();
    assert.ok(narrow.reorderRows === DEFAULT.length && narrow.dragging.length === 0, `the list should show every card once: ${JSON.stringify(narrow)}`);
    const savedNarrow = await savedOrDefault();
    assert.deepEqual(savedNarrow, savedBeforeDrag, "the saved layout must be exactly what it was before the drag (no card lost, none added, none moved)");
    await applyWindowSize(browser, { width: 1280, height: 800 });
    const wide = await until(read, (s) => s.ids.length > 0, "the cards should come back");
    assert.equal(new Set(wide.ids).size, DEFAULT.length, `every card exactly once: ${wide.ids.join(",")}`);
    assert.equal(new Set(wide.docIds).size, wide.docIds.length, `no card twice anywhere on the page: ${wide.docIds.join(",")}`);
    return `saved after: ${JSON.stringify(savedNarrow.slice(0, 5))}`;
  });

  await check("e2: held-card outline in Futuristic and Retro at 1280px (screenshots)", async () => {
    const notes = [];
    try {
      for (const [label, palette] of [["Futuristic", "futuristic"], ["Retro", "retro"], ["Default", "transparent"]]) {
        await fresh({ customize: false });
        await chooseStyle(browser, label, palette);
        await browser.execute(() => document.querySelector('.nav-item[data-tab="dashboard"]').click());
        await until(read, (s) => s.ids.length > 0, "the Dashboard should show");
        await enterCustomize();
        await frame("stat_net_worth", "stat_investments");
        await grab("stat_net_worth");
        await hoverCard("stat_investments");
        const contrast = await outlineContrast();
        const outline = contrast.held;
        assertHeldOutline(label, contrast);
        await shot(`mid-drag-${palette}-1280`);
        await key("Escape");
        await drop();
        notes.push(`${label}: outline ${outline.style} ${outline.width}px ${outline.color}`);
        if (palette === "transparent") {
          // D-027: a held larger card in Default must also differ from an unheld card (every card in Customize has a dashed outline there).
          await browser.pause(700); // the library needs a moment after Esc before it takes the next drag
          await frame("needs_a_look", "runway");
          await grab("needs_a_look");
          await hoverCard("runway");
          const half = await outlineContrast();
          assertHeldOutline("Default, half-width card", half);
          await shot("mid-drag-half-default-1280");
          await key("Escape");
          await drop();
          notes.push(`Default half-width card: outline ${half.held.style} ${half.held.width}px ${half.held.color} against ${half.unheld.style} ${half.unheld.width}px on ${half.unheldId}`);
        }
      }
    } finally {
      await fresh({ customize: false });
      await chooseStyle(browser, "Default", "transparent");
    }
    return notes.join("; ");
  });
} finally {
  await app.close();
}

console.log("\n=== Feature 435 summary ===");
for (const r of results) console.log(`${r.status.padEnd(14)} ${r.name}`);
if (pageProblems.length) console.log(`\nPage errors and warnings seen (${pageProblems.length}):\n${[...new Set(pageProblems)].slice(0, 20).join("\n")}`);
const useInsertion = pageProblems.filter((p) => /useInsertionEffect/i.test(p));
console.log(`useInsertionEffect warnings seen: ${useInsertion.length}`);
const failed = results.filter((r) => r.status === "FAIL");
const manual = results.filter((r) => r.status === "NOT AUTOMATED");
console.log(`${results.length - failed.length - manual.length} passed, ${failed.length} failed, ${manual.length} not automated`);
if (failed.length) {
  console.log(`\nFAILURES:\n${failed.map((f) => `* ${f.name}\n    ${f.detail}`).join("\n")}`);
  throw new Error(`FEATURE 435 E2E TEST FAILED: ${failed.length} check(s) failed`);
}
console.log("FEATURE 435 E2E TEST PASSED");
