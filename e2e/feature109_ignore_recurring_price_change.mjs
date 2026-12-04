import assert from "node:assert/strict";
import { makeTempDir } from "./lib/tempDir.mjs";
import path from "node:path";
import { dismissStatusMessages, launchApp } from "./harness.mjs";
import { seedFixture } from "./lib/seed.mjs";

const dbDir = await seedFixture(`
import datetime
today = datetime.date.today().isoformat()
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Checking', 'checking', '1000')")
acct = cur.lastrowid
for merchant, old, new in [('Stream Service', '-15', '-20'), ('Venmo', '-175', '-10'), ('Home Internet', '-60', '-65')]:
    cur.execute("INSERT INTO recurring (merchant, amount, cadence, anchor_date, account_id) VALUES (?, ?, 'monthly', ?, ?)", (merchant, old, today, acct))
    cur.execute("INSERT INTO transactions (account_id, date, description, amount, fingerprint) VALUES (?, ?, ?, ?, ?)", (acct, today, merchant, new, merchant))
`);

async function storedItems(browser) {
  return browser.executeAsync((done) => {
    window.__TAURI_INTERNALS__.invoke("list_recurring").then(done, (e) => done({ error: String(e) }));
  });
}

async function checkAmounts(browser) {
  const items = await storedItems(browser);
  assert.equal(Number(items.find((r) => r.merchant === "Stream Service").amount), -15);
  assert.equal(Number(items.find((r) => r.merchant === "Venmo").amount), -175);
  assert.equal(Number(items.find((r) => r.merchant === "Home Internet").amount), -65);
}

const app = await launchApp({ dbDir });
try {
  const { browser } = app;
  await (await browser.$("button*=Recurring")).click();
  const banner = browser.$("[data-price-alerts]");
  const change = (merchant) => browser.$(`[data-suggested-price-change="${merchant}"]`);
  const shots = makeTempDir("vault-recurring-price-review-");
  await change("Stream Service").waitForExist({ timeout: 10000 });
  await dismissStatusMessages(browser);
  assert.equal(await browser.$$("[data-suggested-price-change]").length, 3);
  assert.equal((await banner.$$("button")).length, 1);
  assert.equal(await banner.$("button").getText(), "Review price changes");
  assert.match(await banner.getText(), /3 price changes to review/);
  await browser.saveScreenshot(path.join(shots, "recurring-price-review-wide.png"));
  await browser.setWindowSize(390, 850);
  await browser.execute(() => document.querySelector("[data-price-alerts] button").focus());
  await browser.keys("Enter");
  const focus = await browser.execute(() => ({
    id: document.activeElement?.id,
    outline: getComputedStyle(document.activeElement).outlineStyle,
    width: getComputedStyle(document.activeElement).outlineWidth,
  }));
  assert.deepEqual(focus, { id: "recurring-price-changes", outline: "solid", width: "2px" });
  const layout = await browser.execute(() => ({
    width: window.innerWidth,
    fits: [...document.querySelectorAll("[data-suggested-price-change]")].every((row) => {
      const bounds = row.getBoundingClientRect();
      return [...row.querySelectorAll("button")].every((button) => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1 && rect.height > 0;
      });
    }),
  }));
  assert.ok(layout.width <= 520 && layout.fits, `price-change buttons fit at phone width: ${JSON.stringify(layout)}`);
  await browser.saveScreenshot(path.join(shots, "recurring-price-review-phone.png"));

  await change("Stream Service").$("button=Ignore").click();
  await change("Stream Service").waitForExist({ reverse: true, timeout: 10000 });
  assert.match(await banner.getText(), /2 price changes to review/);
  await change("Home Internet").$("button=Update to $65.00").click();
  await change("Home Internet").waitForExist({ reverse: true, timeout: 10000 });
  assert.match(await banner.getText(), /1 price change to review/);
  assert.ok(await change("Venmo").isExisting(), "the other change survives both actions");
  await change("Venmo").$("button=Ignore").click();
  await browser.$("[data-price-alerts]").waitForExist({ reverse: true, timeout: 10000 });
  await checkAmounts(browser);
  await browser.setWindowSize(1280, 800);
  await (await browser.$("button*=Dashboard")).click();
  await browser.waitUntil(async () => !(await browser.$(".page").getText()).includes("changed price"), { timeout: 10000 });
  await (await browser.$("button*=Recurring")).click();
  assert.equal(await browser.$("[data-price-alerts]").isExisting(), false);
} finally {
  await app.close();
}

// A real process restart proves the dismissal belongs to the profile, not component state.
const reopened = await launchApp({ dbDir });
try {
  const { browser } = reopened;
  await (await browser.$("button*=Recurring")).click();
  await browser.$("[data-match-state='paid']").waitForExist({ timeout: 10000 });
  assert.equal(await browser.$("[data-price-alerts]").isExisting(), false);
  await checkAmounts(browser);
} finally {
  await reopened.close();
}
console.log("FEATURE 109 E2E TEST PASSED");
