// E2E test for the "Add transaction" dialog's backdated-transaction
// warning: a transaction dated on or before a balance the person typed
// (a manual correction) can't move today's balance — see
// Store::account_balance_as_of's `since_date` on the backend. The dialog
// should warn about this instead of letting it be a silent surprise (the
// real scenario that prompted this feature: an old transaction added to a
// Car Loan account left "owed" completely unchanged with no explanation).
//
// A monthly rollover snapshot is different: the first launch of a month
// records one as of yesterday, and a transaction that arrives late (dated on
// or before it, after the typed balance) is added to it, so it does move
// today's balance and gets no warning.
//
// Run with: node e2e/feature58_backdated_transaction_warning.mjs

import { launchApp } from "./harness.mjs";
import { seedFixture } from "./lib/seed.mjs";
import { displayDate } from "./lib/dates.mjs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { enterTransactionAmount } from "./lib/transactionAmount.mjs";

function query(dbDir, sql) {
  const dbPath = path.join(dbDir, "vaultspend.db");
  const out = execFileSync("python", [
    "-c",
    `
import sqlite3, json
con = sqlite3.connect(r"${dbPath}")
cur = con.cursor()
cur.execute("""${sql}""")
print(json.dumps(cur.fetchall()))
`,
  ]);
  return JSON.parse(out.toString());
}

// Local-date math (not toISOString, which reads the UTC calendar day and
// can silently land on the wrong side of a day boundary — see format.ts's
// own toLocalIsoDate doc comment) so the checkpoint date seeded here and
// the date typed into the UI agree exactly.
function isoDateDaysAgo(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
const dayBefore = isoDateDaysAgo(2);
const yesterday = isoDateDaysAgo(1);
const today = isoDateDaysAgo(0);

// A checking account whose balance was manually corrected as of
// "yesterday" (stored, like the app does, dated the day before it). The
// app's first launch then records a monthly rollover snapshot as of yesterday.
const dbDir = await seedFixture(`
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Checking', 'checking', '1000.00')")
checking_id = cur.lastrowid
cur.execute(
    "INSERT INTO balance_resets (account_id, period, reset_date, balance) VALUES (?, ?, ?, ?)",
    (checking_id, "manual:${yesterday}", "${dayBefore}", "1200.00"),
)
`);

async function setDateField(browser, iso) {
  const input = await browser.$('input[aria-label="Date"]');
  await input.waitForExist({ timeout: 10000 });
  // The box is a text field: set its text to a canonical ISO date (every region accepts it, like a paste)
  // and fire the "input" event React listens to.
  await browser.execute((el, value) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, input, iso);
  return input;
}

const app = await launchApp({ dbDir });
try {
  const ledgerNav = await app.browser.$("button*=Transactions");
  await ledgerNav.click();

  const addButton = await app.browser.$("button*=Add transaction");
  await addButton.waitForExist({ timeout: 10000 });
  await addButton.click();

  // Dated exactly on the typed balance's checkpoint — this transaction
  // cannot move today's balance. Warning must appear, naming the account
  // and the checkpoint date.
  await setDateField(app.browser, dayBefore);
  const warning = await app.browser.$(".field-warning");
  await warning.waitForExist({ timeout: 5000 });
  // WebView can expose the node before the modal entrance animation paints its text.
  await app.browser.waitUntil(async () => (await warning.getText()).trim().length > 0, {
    timeout: 5000,
    timeoutMsg: "the backdated warning should become readable",
  });
  const warningText = await warning.getText();
  console.log("warning text (backdated):", warningText);
  // The checkpoint date reads the way every date on screen does ("Oct 5"), not as the stored 2026-10-05.
  if (!warningText.includes("Checking") || !warningText.includes(`as of ${displayDate(dayBefore)} `)) {
    throw new Error(`expected the warning to name the account and checkpoint date (${displayDate(dayBefore)}): "${warningText}"`);
  }

  // Dated after the typed balance but inside yesterday's rollover snapshot —
  // a late transaction is added to that snapshot, so no warning.
  await setDateField(app.browser, yesterday);
  const lateWarning = await app.browser.$$(".field-warning");
  if (lateWarning.length !== 0) {
    throw new Error(`expected no warning for a transaction the rollover snapshot will absorb, found ${lateWarning.length}`);
  }

  // Today's default date is always after any checkpoint (a checkpoint is
  // always dated at latest yesterday) — still no warning.
  await setDateField(app.browser, today);
  const stillWarning = await app.browser.$$(".field-warning");
  if (stillWarning.length !== 0) {
    throw new Error(`expected the warning to be gone for a today-dated transaction, found ${stillWarning.length}`);
  }

  // Actually submit the late one, dated inside yesterday's rollover snapshot.
  await setDateField(app.browser, yesterday);
  const descriptionInput = await app.browser.$('input[placeholder=\'e.g. "Coffee shop"\']');
  await descriptionInput.setValue("Old grocery run");
  await enterTransactionAmount(app.browser, await app.browser.$(".modal-panel"), "-50.00");
  const submit = await app.browser.$(".modal-panel").$("button=Add transaction");
  await submit.click();

  // Wait for the ledger refresh to actually land (the new row showing up
  // is the signal) before checking the Accounts page's balance.
  await app.browser.waitUntil(
    async () => {
      const rows = await app.browser.$$("tbody tr");
      return rows.length >= 1;
    },
    { timeout: 10000 },
  );

  const accountsNav = await app.browser.$("button*=Accounts");
  await accountsNav.click();
  const balanceEl = await app.browser.$(".bal.amount-editable");
  await balanceEl.waitForExist({ timeout: 10000 });
  const balanceText = await balanceEl.getText();
  console.log("balance after adding the late transaction:", balanceText);
  if (!balanceText.includes("1,150.00")) {
    throw new Error(`expected the late transaction to count, leaving today's balance at $1,150.00, got "${balanceText}"`);
  }
} finally {
  await app.close();
}

// Confirm directly in the database too: the transaction really was recorded.
const txRow = query(dbDir, "SELECT amount, date FROM transactions WHERE description = 'Old grocery run'");
console.log("transaction row:", txRow);
if (txRow.length !== 1 || txRow[0][0] !== "-50.00" || txRow[0][1] !== yesterday) {
  throw new Error(`expected one -50.00 transaction dated ${yesterday}, got ${JSON.stringify(txRow)}`);
}

console.log("FEATURE 58 E2E TEST PASSED");
