// VS-114/115/116: a layout saved before the combined cards were split comes through an upgrade in its own order,
// a card's width is chosen with its size menu, a removed Insights card stays removed, and a restart keeps all of it.
// The seeded layout is a rearranged one (not any earlier default, which would simply become the new default) and has
// no `dashboard_card_settings` key, which is how a profile from an older build looks.
//
// Run with: node e2e/run-all.mjs --spec=437
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, launchApp, menuOptionLabels, waitUntilOrDiagnose } from "./harness.mjs";
import { seedHouseholdDatabase } from "./household-demo.mjs";
import { freshTestDbDir } from "./lib/seed.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const OLD = ["stat_cash", "needs_a_look", "budget_bills", "trend_spending", "recent_transactions", "stat_net_worth"];
const UPGRADED = ["stat_cash", "needs_a_look", "insights", "month_budget", "upcoming_bills", "net_worth_trend", "spending_this_month", "recent_transactions", "stat_net_worth"];

const dbDir = freshTestDbDir();
await seedHouseholdDatabase(dbDir);
execFileSync("python", ["-c", `
import json, sqlite3, sys
with sqlite3.connect(sys.argv[1]) as con:
    con.execute("INSERT OR REPLACE INTO profile_ui_state (key, value) VALUES ('dashboard_layout', ?)", (sys.argv[2],))
    con.execute("DELETE FROM profile_ui_state WHERE key = 'dashboard_card_settings'")
`, path.join(dbDir, "vaultspend.db"), JSON.stringify(OLD)]);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature437-");
fs.mkdirSync(shots, { recursive: true });

let app = await launchApp({ dbDir });

const onScreen = () =>
  app.browser.execute(() => {
    const grid = document.querySelector(".dashboard-grid")?.getBoundingClientRect();
    return [...document.querySelectorAll(".dashboard-grid > [data-widget-id]")].map((c) => ({
      id: c.getAttribute("data-widget-id"),
      width: Number(c.getAttribute("data-card-width")),
      share: Math.round((c.getBoundingClientRect().width / grid.width) * 100) / 100,
      title: c.querySelector(".card-head .reports-section-title")?.textContent ?? c.querySelector(".stat-label")?.textContent ?? null,
    }));
  });
const saved = (key) =>
  app.browser.executeAsync((key, done) => {
    window.__TAURI_INTERNALS__.invoke("get_profile_ui_state", { key }).then((raw) => done(raw ? JSON.parse(raw) : null), (e) => done({ error: String(e) }));
  }, key);
async function until(read, ok, message) {
  let last;
  await waitUntilOrDiagnose(app.browser, async () => Boolean(ok((last = await read()))), { timeout: 10000, timeoutMsg: message, extra: async () => JSON.stringify(last) });
  return last;
}
const ids = (cards) => cards.map((c) => c.id);
const card = (cards, id) => cards.find((c) => c.id === id);
const assertSizes = (cards, label) => {
  assert.deepEqual(ids(cards), UPGRADED.filter((id) => id !== "insights"), `${label}: the order`);
  assert.equal(card(cards, "upcoming_bills").width, 12, `${label}: Upcoming bills stays full width`);
  assert.ok(card(cards, "upcoming_bills").share >= 0.99, `${label}: and is drawn the grid's width: ${card(cards, "upcoming_bills").share}`);
  assert.equal(card(cards, "month_budget").width, 6, `${label}: an unsized card keeps its default`);
  assert.equal(card(cards, "net_worth_trend").width, 6, `${label}: the trend split out of the combined card is half width`);
  assert.equal(card(cards, "stat_cash").width, 3, `${label}: a stat tile keeps its default`);
};

try {
  await app.browser.setWindowSize(1440, 1000);
  const upgraded = await until(onScreen, (c) => c.length === UPGRADED.length, "the upgraded layout should show");
  assert.deepEqual(ids(upgraded), UPGRADED, "combined cards split where they stood, Insights right after To do");
  const title = (id) => card(upgraded, id).title;
  assert.equal(title("insights"), "Insights");
  assert.equal(title("net_worth_trend"), "Net worth trend");
  assert.match(title("spending_this_month"), /^Spending in .+ so far$/);
  assert.match(title("month_budget"), /budget$/);
  assert.equal(title("upcoming_bills"), "Upcoming bills");
  assert.equal(await saved("dashboard_card_settings"), null, "opening the Dashboard saves nothing by itself");
  await app.browser.saveScreenshot(path.join(shots, "437-upgraded.png"));

  await chooseMenuOption(await app.browser.$(".layout-select-toggle"), { label: "Customize" });
  const tileSize = await app.browser.$('[data-widget-id="stat_cash"] .dashboard-widget-size .menu-select-toggle');
  await tileSize.waitForExist({ timeout: 8000 });
  assert.deepEqual(await menuOptionLabels(tileSize), ["Quarter width", "One third width", "Half width"], "a stat tile offers tile sizes");
  const size = await app.browser.$('[data-widget-id="upcoming_bills"] .dashboard-widget-size .menu-select-toggle');
  await size.waitForExist({ timeout: 8000 });
  await size.scrollIntoView({ block: "center" });
  assert.deepEqual(await menuOptionLabels(size), ["One third width", "Half width", "Two thirds width", "Full width"]);
  await chooseMenuOption(size, { label: "Full width" });
  await until(() => saved("dashboard_card_settings"), (s) => s?.cards?.upcoming_bills?.width === 12, "the width should be saved");
  assert.deepEqual(await saved("dashboard_card_settings"), { version: 2, cards: { net_worth_trend: { width: 6 }, upcoming_bills: { width: 12 } } });
  assert.deepEqual(await saved("dashboard_layout"), UPGRADED, "choosing a size leaves the order alone");

  const remove = await app.browser.$('[data-widget-id="insights"] button[aria-label="Remove widget"]');
  await remove.scrollIntoView({ block: "center" });
  await remove.click();
  await until(() => saved("dashboard_layout"), (l) => Array.isArray(l) && !l.includes("insights"), "removing Insights should be saved");
  await (await app.browser.$("[data-customize-done]")).scrollIntoView({ block: "center" });
  await (await app.browser.$("[data-customize-done]")).click();
  assertSizes(await until(onScreen, (c) => c.length === UPGRADED.length - 1, "Insights should be gone"), "before the restart");

  await app.close();
  app = await launchApp({ dbDir });
  await app.browser.setWindowSize(1440, 1000);
  const after = await until(onScreen, (c) => c.length === UPGRADED.length - 1 && card(c, "upcoming_bills")?.width === 12, "the layout and width should come back after a restart");
  assertSizes(after, "after the restart");
  await (await app.browser.$('[data-widget-id="upcoming_bills"]')).scrollIntoView({ block: "center" });
  await app.browser.saveScreenshot(path.join(shots, "437-after-restart.png"));

  // A person who removes every card meant it: the Dashboard stays empty after a restart, says how to add cards, and Default brings them back.
  await chooseMenuOption(await app.browser.$(".layout-select-toggle"), { label: "Customize" });
  for (let left = after.length; left > 0; left--) {
    const remove = await app.browser.$('.dashboard-grid [data-widget-id] button[aria-label="Remove widget"]');
    await remove.scrollIntoView({ block: "center" });
    await remove.click();
    await until(onScreen, (c) => c.length === left - 1, "each Remove should take one card off");
  }
  await (await app.browser.$("[data-customize-done]")).click();
  await until(() => saved("dashboard_layout"), (l) => Array.isArray(l) && l.length === 0, "the empty layout should be saved");
  const hint = "Your Dashboard has no cards. Open the Layout menu and choose Customize, then + Add widget, or choose Default.";
  const emptyHint = () => app.browser.execute(() => document.querySelector("[data-empty-dashboard]")?.textContent ?? null);
  assert.equal(await until(emptyHint, Boolean, "an empty Dashboard should say how to add cards"), hint);
  await app.close();
  app = await launchApp({ dbDir });
  await app.browser.setWindowSize(1440, 1000);
  assert.equal(await until(emptyHint, Boolean, "after a restart the Dashboard should still be empty and say so"), hint);
  assert.deepEqual(await onScreen(), [], "no card comes back by itself after a restart");
  await chooseMenuOption(await app.browser.$(".layout-select-toggle"), { value: "default" });
  assert.ok((await until(onScreen, (c) => c.length > 10, "Default should bring the cards back")).length > 10);
  assert.equal(await emptyHint(), null, "the hint goes once there are cards");
  console.log("FEATURE 437 PASSED: an old layout upgrades in its own order, a chosen width and a removed Insights card survive a restart, and a Dashboard emptied on purpose stays empty until Default is chosen.");
} finally {
  await app.close();
}
