// E2E test: a purchase added by hand is matched when the bank file lists it (VS-176), in the compiled app.
//
//   1. Add a transaction by hand with a receipt, then import a file holding the bank's copy of it: Import
//      stays off until the person answers, "Same purchase" keeps one row with the bank's description, the
//      category and the receipt. Changing the row's account takes the suggestion away, and changing it
//      back brings it back.
//   2. The same file again: the row is "Already added" and nothing is suggested.
//   3. A second entry is matched first with a row the bank still shows as pending, then with the posted row.
//   4. The suggestion in a small window and in the other looks.
//
// The file pickers are answered by stubFilePicker (harness.mjs), so the real Windows dialog is not covered.
//
// Run with: node e2e/run-all.mjs --spec=447

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, launchApp, stubFilePicker, waitForDataLoaded, waitUntilOrDiagnose } from "./harness.mjs";
import { startImportInto } from "./lib/importAccount.mjs";
import { isoDaysFromNow } from "./lib/dates.mjs";
import { seedFixture } from "./lib/seed.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature447-");
fs.mkdirSync(shotsDir, { recursive: true });
const dbDir = await seedFixture(`
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Checking', 'checking', '1000.00')")
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Savings', 'savings', '500.00')")
cur.execute("INSERT OR IGNORE INTO categories (name) VALUES ('Dining Out')")
`);

const files = makeTempDir("vaultspend-feature447-files-");
const picture = path.join(files, "till slip.png");
fs.writeFileSync(
  picture,
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQI12P4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC", "base64"),
);
const csv = (name, header, row) => {
  const file = path.join(files, name);
  fs.writeFileSync(file, `${header}\n${row}\n`);
  return file;
};
const coffee = csv("coffee.csv", "Date,Description,Amount", `${isoDaysFromNow(-2)},QQXZ CAFE 0042,-6.50`);
const lunchPending = csv("lunch-pending.csv", "Date,Description,Amount,Pending", `${isoDaysFromNow(-1)},QQXZ LUNCH PENDING,-12.00,yes`);
const lunchPosted = csv("lunch-posted.csv", "Date,Description,Amount", `${isoDaysFromNow(0)},QQXZ LUNCH POSTED 7,-12.00`);
const snack = csv("snack.csv", "Date,Description,Amount", `${isoDaysFromNow(0)},QQXZ SNACK 9,-3.25`);

// A match and a row that needs a category, so the foot of the review carries both messages.
const busyFoot = csv("busy-foot.csv", "Date,Description,Amount", `${isoDaysFromNow(0)},QQXZ SNACK 9,-3.25\n${isoDaysFromNow(0)},QQXZ UNKNOWABLE 5,-1.15`);
const query = (sql) =>
  JSON.parse(
    execFileSync("python", ["-c", "import sqlite3,sys,json;c=sqlite3.connect(sys.argv[1]);print(json.dumps(c.execute(sys.argv[2]).fetchall()))", path.join(dbDir, "vaultspend.db"), sql], {
      encoding: "utf8",
    }),
  );
const stored = (amount) => query(`SELECT description, category, awaiting_bank, (SELECT COUNT(*) FROM receipts r WHERE r.transaction_id = t.id) FROM transactions t WHERE amount = '${amount}' AND deleted_at IS NULL`);

const app = await launchApp({ dbDir });
const { browser } = app;

const shot = async (name) => {
  await browser.pause(400); // a dialog fades in; photograph it once it is solid
  await browser.saveScreenshot(path.join(shotsDir, `${name}.png`));
};
/** What "pressed" looks like must differ from "not pressed" in every look, or the answer can't be seen. */
const assertPressedShows = async (look) => {
  const [pressed, other] = await browser.execute(() =>
    [...document.querySelectorAll("[data-match-row] button")].map((b) => {
      const s = getComputedStyle(b);
      return { backgroundColor: s.backgroundColor, boxShadow: s.boxShadow, borderColor: s.borderTopColor };
    }),
  );
  console.log(`${look}: pressed ${JSON.stringify(pressed)} / not ${JSON.stringify(other)}`);
  assert.notDeepEqual(pressed, other, `${look}: the chosen answer should look different`);
};
const until = (condition, timeoutMsg, ...args) => waitUntilOrDiagnose(browser, () => browser.execute(condition, ...args), { timeout: 20000, timeoutMsg });
const bodyHas = (text) => until((t) => document.body.innerText.includes(t), `the page should say "${text}"`, text);
const openTransactions = async () => {
  await browser.execute(() => [...document.querySelectorAll("nav button")].find((b) => b.textContent.trim() === "Transactions").click());
  await browser.$('input[aria-label="Search description"]').waitForExist({ timeout: 10000 });
};
const click = async (selector) => {
  const element = await browser.$(selector);
  await element.waitForClickable({ timeout: 10000 });
  await element.click();
};
const importButton = () => browser.$("button[data-import-confirm]");
const same = () => browser.$('button[aria-label^="Same purchase for"]');
const suggestions = () => browser.execute(() => document.querySelectorAll("[data-match-row]").length);

async function addByHand(description, amount, receipt) {
  await click("button*=Add transaction");
  await browser.$(".modal-panel").waitForExist({ timeout: 10000 });
  await chooseMenuOption(await browser.$('.modal-panel button[aria-label^="Account"]'), { label: "Checking" });
  await (await browser.$('.modal-panel input[placeholder=\'e.g. "Coffee shop"\']')).setValue(description);
  await (await browser.$(".modal-panel input[data-amount-input]")).setValue(amount);
  await chooseMenuOption(await browser.$('.modal-panel button[aria-label^="Category"]'), { label: "Dining Out" });
  if (receipt) {
    await stubFilePicker(browser, [receipt]);
    await (await (await browser.$(".modal-panel")).$("button=Add receipt")).click();
    await until(() => Boolean(document.querySelector(".receipt-picks li span")), "the chosen file is listed");
  }
  await (await browser.$('.modal-panel button[type="submit"]')).click();
  await browser.$(".modal-panel").waitForExist({ reverse: true, timeout: 10000 });
}

async function openImport(file) {
  await stubFilePicker(browser, [file]);
  await startImportInto(browser, "Checking");
  const keep = await browser.$("button=Keep as-is");
  await keep.waitForDisplayed({ timeout: 10000, timeoutMsg: "the import should ask about signs first" });
  await keep.click();
  // Cancel is always there; Import is not when the file holds nothing new.
  await (await browser.$("button[data-import-cancel]")).waitForExist({ timeout: 10000, timeoutMsg: "the review should open" });
}

/** Closes whatever opens on the new rows after an import. */
async function afterImport(text) {
  await bodyHas(text);
  const close = await browser.$("[data-inbox-close]");
  if (await close.isExisting()) {
    await close.click();
    await close.waitForExist({ reverse: true, timeout: 5000 });
  }
}

try {
  await waitForDataLoaded(browser);
  await browser.setWindowSize(1440, 1000);
  await openTransactions();

  // ---- 1. Added by hand, then the bank lists it -------------------------------------------------
  // Typed the way a person would, without the bank's second decimal place.
  await addByHand("QQXZ Coffee", "6.5", picture);
  assert.deepEqual(stored("-6.5"), [["QQXZ Coffee", "Dining Out", 1, 1]]);

  await openImport(coffee);
  await bodyHas("Looks like one you added");
  await bodyHas('You added: "QQXZ Coffee"');
  assert.equal(await (await importButton()).isEnabled(), false, "Import waits for the answer");
  await bodyHas("1 row may be one you added");
  await shot("01-suggested");

  const rowAccount = () => browser.$('button[aria-label^=\'Account for "QQXZ CAFE 0042"\']');
  await chooseMenuOption(await rowAccount(), { label: "Savings" });
  await until(() => !document.querySelector("[data-match-row]"), "no suggestion on the other account");
  await chooseMenuOption(await rowAccount(), { label: "Checking" });
  await until(() => Boolean(document.querySelector("[data-match-row]")), "the suggestion comes back");
  assert.equal(await (await importButton()).isEnabled(), false);

  await click("button=Show it");
  assert.match(await browser.execute(() => document.activeElement.getAttribute("aria-label")), /^Same purchase for QQXZ CAFE 0042/);
  await (await same()).click();
  await until(() => document.querySelector("button[data-import-confirm]")?.disabled === false, "answered, so Import is on");
  await shot("02-answered");
  await (await importButton()).click();
  await afterImport("matched 1 with ones you added");
  assert.deepEqual(stored("-6.50"), [["QQXZ CAFE 0042", "Dining Out", 0, 1]], "one row, the bank's description, category and receipt kept");
  await until(() => Boolean(document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]')), "the paperclip stays");
  await shot("03-matched-ledger");

  // ---- 2. The same file again --------------------------------------------------------------------
  await openImport(coffee);
  await bodyHas("Already added");
  assert.equal(await suggestions(), 0);
  await shot("04-already-added");
  await click("button[data-import-cancel]");

  // ---- 3. Pending first, then posted -------------------------------------------------------------
  await addByHand("QQXZ Lunch", "12.00");
  await openImport(lunchPending);
  assert.equal(await suggestions(), 0, "an unticked row asks nothing");
  await click('input[aria-label^="Include QQXZ LUNCH PENDING"]');
  await (await same()).waitForClickable({ timeout: 10000 });
  await (await same()).click();
  await (await importButton()).click();
  await afterImport("matched 1 with ones you added");
  assert.deepEqual(stored("-12.00"), [["QQXZ LUNCH PENDING", "Dining Out", 1, 0]], "still waiting for the posted row");

  await openImport(lunchPosted);
  await (await same()).waitForClickable({ timeout: 10000 });
  await (await same()).click();
  await (await importButton()).click();
  await afterImport("matched 1 with ones you added");
  assert.deepEqual(stored("-12.00"), [["QQXZ LUNCH POSTED 7", "Dining Out", 0, 0]]);

  // ---- 4. Small window and the other looks -------------------------------------------------------
  await addByHand("QQXZ Snack", "3.25");
  await openImport(busyFoot);
  await bodyHas("1 row still needs a category");
  await bodyHas("1 row may be one you added");
  const [cancelTop, importTop] = await browser.execute(() => ["[data-import-cancel]", "[data-import-confirm]"].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
  await shot("05-both-messages");
  assert.equal(importTop, cancelTop, "Cancel and Import stay side by side");
  const height = await browser.execute(() => document.querySelector("[data-import-confirm]").getBoundingClientRect().height);
  assert.ok(height < 50, `Import keeps its button shape beside two lines of messages (${height}px tall)`);
  await click("button[data-import-cancel]");

  await openImport(snack);
  await browser.setWindowSize(800, 600);
  await (await same()).waitForExist({ timeout: 10000 });
  await shot("05-small-window");
  await click("button[data-import-cancel]");
  for (const [label, palette] of [["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await browser.setWindowSize(1440, 1000);
    await chooseStyle(browser, label, palette);
    await openTransactions();
    await openImport(snack);
    await (await same()).click();
    await shot(`06-${palette}`);
    await assertPressedShows(palette);
    await click("button[data-import-cancel]");
  }
  assert.deepEqual(stored("-3.25"), [["QQXZ Snack", "Dining Out", 1, 0]], "cancelling changes nothing");
  console.log(`PASS match hand entries (screenshots in ${shotsDir})`);
} finally {
  await app.close();
}
