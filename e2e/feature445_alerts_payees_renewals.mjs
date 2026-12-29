// E2E test for payee suggestions (VS-174), trials and renewals (VS-99) and the optional alerts (VS-173), on the
// shared practice household.
//
// - Add transaction offers past payees, and choosing one fills in its usual category.
// - Recurring shows the trial, the item still to cancel and the canceled one; saving trial and renewal details
//   reaches the database; To do lists the decision and the charge after canceling.
// - Settings starts with every alert off; turned on, they produce notifications that name no amount.
// - The three new surfaces do not scroll sideways at a phone's width.
//
// Alerts are read through the debug build's `debug_check_alerts`, so no system notification is relied on.
//
// Run with: node e2e/run-all.mjs --spec=445

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { launchApp, menuSelectValue, openSettingsGroup, waitForDataLoaded, waitUntilOrDiagnose } from "./harness.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { localToday } from "./lib/practice-data/mainHousehold.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature445-");
fs.mkdirSync(shotsDir, { recursive: true });
const dbDir = makeTempDir("vaultspend-feature445-db-");
await seedMainHousehold(dbDir);
const app = await launchApp({ dbDir });
const { browser } = app;

const clickNav = async (label) => {
  for (const item of await browser.$$("nav button")) {
    if ((await item.getText()).trim() === label) return item.click();
  }
  throw new Error(`no ${label} in the sidebar`);
};
const call = async (command, args = {}) => {
  const result = await browser.executeAsync((command, args, done) => {
    window.__TAURI_INTERNALS__.invoke(command, args).then((ok) => done({ ok }), (e) => done({ error: String(e) }));
  }, command, args);
  if (result.error) throw new Error(`${command}: ${result.error}`);
  return result.ok;
};
const waitFor = (condition, timeoutMsg, ...args) =>
  waitUntilOrDiagnose(browser, () => browser.execute(condition, ...args), { timeout: 15000, timeoutMsg });
const shot = (name) => browser.saveScreenshot(path.join(shotsDir, `445-${name}.png`));

const phoneLayout = (on) => browser.execute((on) => document.documentElement.toggleAttribute("data-phone", on), on);

/** Screenshots `selector` on a desktop window and at a phone's width in the iPhone layout (the attribute
 * phoneLayout.ts sets at startup), and fails if it scrolls sideways or sticks out. */
async function atBothWidths(name, selector) {
  for (const width of [1280, 390]) {
    await phoneLayout(width === 390);
    await browser.setWindowSize(width, 900);
    await browser.pause(400);
    const fit = await browser.execute((selector) => {
      const el = document.querySelector(selector);
      el.scrollIntoView({ block: "start" });
      const r = el.getBoundingClientRect();
      return { sideways: el.scrollWidth - el.clientWidth, left: r.left, right: r.right, view: document.documentElement.clientWidth };
    }, selector);
    await shot(`${name}-${width}`);
    assert.ok(fit.sideways <= 1, `${name} at ${width}px scrolls sideways by ${fit.sideways}px`);
    assert.ok(fit.left >= -1 && fit.right <= fit.view + 1, `${name} at ${width}px sticks out (${fit.left}-${fit.right} of ${fit.view})`);
  }
  await phoneLayout(false);
  await browser.setWindowSize(1280, 900);
}

try {
  await waitForDataLoaded(browser);
  await browser.setWindowSize(1280, 900);

  // To do: the decision coming up and the charge after canceling.
  await clickNav("Dashboard");
  await waitFor(() => document.body.textContent.includes("1 canceled item was charged again"), "To do should flag the charge after canceling");
  await waitFor(() => /to decide on this week/.test(document.body.textContent), "To do should list the coming trial decision");
  await shot("todo");

  // Payee suggestions.
  await clickNav("Transactions");
  await (await browser.$("button*=Add transaction")).click();
  const description = await browser.$(".modal-panel input[role='combobox']");
  await description.waitForExist({ timeout: 10000 });
  await description.setValue("Netf");
  await waitFor(() => [...document.querySelectorAll("[role='option']")].some((o) => o.textContent === "Netflix"), "Netflix should be suggested");
  await atBothWidths("payee-suggestions", ".modal-panel");
  // Resizing may have closed the list; one more letter opens it again (setValue would append to the React box).
  await description.addValue("l");
  const netflix = await browser.$("//div[@role='option'][text()='Netflix']");
  await netflix.waitForExist({ timeout: 10000 });
  await netflix.click();
  assert.equal(await description.getValue(), "Netflix");
  let category = null;
  await waitUntilOrDiagnose(browser, async () => {
    for (const toggle of await browser.$$(".modal-panel .menu-select-toggle")) {
      if ((await menuSelectValue(toggle)) === "Subscriptions") category = toggle;
    }
    return category !== null;
  }, { timeoutMsg: "choosing Netflix should fill in its usual category" });
  await browser.keys("Escape");
  await (await browser.$(".modal-panel")).waitForExist({ reverse: true, timeout: 10000 });

  // Recurring: what each row says, and saving details.
  await clickNav("Recurring");
  await waitFor(() => Boolean(document.querySelector("[data-recurring-table]")), "Recurring should list the household's items");
  const rows = await browser.execute(() =>
    Object.fromEntries([...document.querySelectorAll("[data-recurring-table] tbody tr")].map((tr) => [tr.querySelector("td")?.textContent ?? "", tr.textContent])),
  );
  const row = (name) => Object.entries(rows).find(([merchant]) => merchant.includes(name))?.[1] ?? "";
  assert.match(row("Netflix"), /Trial ends/);
  assert.match(row("Netflix"), /Decide by/);
  assert.match(row("Iron Works Gym"), /Still expected until you mark it Canceled/);
  assert.match(row("Meal Kit Box"), /[Cc]harged/);
  await atBothWidths("recurring", "[data-recurring-table]");
  // Narrow window first, then the iPhone's own layout (the attribute phoneLayout.ts sets at startup): at both,
  // no status choice or row button may sit on another.
  for (const phone of [false, true]) {
    await phoneLayout(phone);
    await browser.setWindowSize(390, 900);
    await browser.pause(400);
    const hits = await browser.execute(() => {
      const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      return [...document.querySelectorAll("[data-recurring-table] tbody tr")].flatMap((tr) => {
        const buttons = [...tr.querySelectorAll("button")].map((b) => ({ label: b.textContent.trim(), box: b.getBoundingClientRect() }));
        return buttons.flatMap((a, i) => buttons.slice(i + 1).filter((b) => hit(a.box, b.box)).map((b) => `${a.label} / ${b.label}`));
      });
    });
    await shot(phone ? "recurring-phone" : "recurring-narrow");
    assert.deepEqual([...new Set(hits)], [], `buttons overlap at 390px (${phone ? "phone layout" : "narrow window"})`);
  }
  await phoneLayout(false);
  await browser.setWindowSize(1280, 900);

  await browser.execute(() => {
    const tr = [...document.querySelectorAll("[data-recurring-table] tbody tr")].find((r) => r.textContent.includes("Rocket Mortgage"));
    [...tr.querySelectorAll("button")].find((b) => b.textContent.trim() === "Trial & renewal").click();
  });
  const dialog = await browser.$(".modal-panel");
  await dialog.waitForExist({ timeout: 10000 });
  await (await dialog.$("textarea")).setValue("Rate review in spring");
  await (await dialog.$("input[type='url']")).setValue("https://example.com/help");
  await atBothWidths("renewal-dialog", ".modal-panel");
  await (await dialog.$("button=Save")).click();
  await dialog.waitForExist({ reverse: true, timeout: 10000 });
  const saved = (await call("list_recurring")).find((r) => r.merchant === "Rocket Mortgage");
  assert.equal(saved.note, "Rate review in spring");
  assert.equal(saved.cancel_url, "https://example.com/help");

  // Alerts: all off to start; turned on, they speak once and name no amount.
  const switches = ["budgets", "low_balance", "large_charges"];
  const openAlertSettings = async () => {
    await clickNav("Settings");
    await openSettingsGroup(browser, "features");
    await (await browser.$("[data-alert='budgets']")).waitForExist({ timeout: 10000 });
  };
  const checked = () => browser.execute((names) => names.map((n) => document.querySelector(`[data-alert='${n}']`).checked), switches);
  await openAlertSettings();
  assert.deepEqual(await checked(), [false, false, false]);
  assert.deepEqual(await call("debug_check_alerts", { today: localToday() }), []);
  // Switched on and read in one step: the app runs its own check after it reloads data, and tells each thing once.
  const { ok: sent, error } = await browser.executeAsync((today, done) => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    invoke("set_alert_settings", { budgets: true, lowBalance: true, largeCharges: true })
      .then(() => invoke("debug_check_alerts", { today }))
      .then((ok) => done({ ok }), (e) => done({ error: String(e) }));
  }, localToday());
  assert.equal(error, undefined);
  console.log("alerts:", JSON.stringify(sent));
  assert.ok(sent.length > 0, "the practice household should give the alerts something to say");
  for (const line of sent) assert.doesNotMatch(line, /[$â‚¬Â£]|\d+\.\d\d/, `an alert shows an amount: ${line}`);
  assert.deepEqual(await call("debug_check_alerts", { today: localToday() }), [], "each thing is told once");

  await clickNav("Dashboard");
  await openAlertSettings();
  await waitFor(() => document.querySelector("[data-alert='budgets']").checked, "the saved switches should show as on");
  assert.deepEqual(await checked(), [true, true, true]);
  await atBothWidths("alert-settings", "[data-background-reminders]");
  for (const on of [false, true]) {
    await (await browser.$("[data-alert='budgets']")).click();
    await waitUntilOrDiagnose(browser, async () => (await call("get_alert_settings")).budgets === on, { timeoutMsg: `the budget switch should be saved as ${on}` });
  }

  console.log("FEATURE 445 E2E TEST PASSED");
} finally {
  await app.close();
}
