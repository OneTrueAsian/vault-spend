// E2E test: receipts on transactions (VS-47), in the compiled app.
//
// The practice household has a made-up photo receipt (Home Depot) and a made-up PDF receipt (Costco Wholesale). This spec
// checks the paperclips and the "Has receipts" filter, draws both receipts, adds a file (and is refused a wrong one),
// saves a copy, removes a receipt, attaches one while adding a transaction, then checks that a receipt survives a bulk delete that is undone, and that the receipts
// of a transaction that stays deleted are kept for a day and gone at the first open after that. The file and save pickers are answered by
// the harness, so the real Windows dialogs are not covered here.
//
// Run with: node e2e/run-all.mjs --spec=446

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chooseRowAction, chooseStyle, launchApp, stubFilePicker, stubSaveDialog, waitForDataLoaded, waitUntilOrDiagnose } from "./harness.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature446-");
fs.mkdirSync(shotsDir, { recursive: true });
const dbDir = makeTempDir("vaultspend-feature446-db-");
await seedMainHousehold(dbDir);

const files = makeTempDir("vaultspend-feature446-files-");
const picture = path.join(files, "till slip.png");
fs.writeFileSync(
  picture,
  Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVQI12P4z8AAAAMBAQAY3Y2wAAAAAElFTkSuQmCC", "base64"),
);
const notAReceipt = path.join(files, "notes.txt");
fs.writeFileSync(notAReceipt, "this is not a receipt");
const savedCopy = path.join(files, "saved slip.png");

const receiptRows = () =>
  JSON.parse(
    execFileSync(
      "python",
      ["-c", "import sqlite3,sys,json;c=sqlite3.connect(sys.argv[1]);print(json.dumps(c.execute('SELECT t.description, r.name FROM receipts r JOIN transactions t ON t.id = r.transaction_id ORDER BY 1').fetchall()))", path.join(dbDir, "vaultspend.db")],
      { encoding: "utf8" },
    ),
  );

const makeDeletionsTwoDaysOld = () =>
  execFileSync("python", ["-c", "import sqlite3,sys;c=sqlite3.connect(sys.argv[1]);c.execute(\"UPDATE transactions SET deleted_at = datetime('now','localtime','-2 days') WHERE deleted_at IS NOT NULL\");c.commit()", path.join(dbDir, "vaultspend.db")]);

let app = await launchApp({ dbDir });
let browser = app.browser;

const shot = async (name) => browser.saveScreenshot(path.join(shotsDir, `${name}.png`));
const until = (condition, timeoutMsg, ...args) => waitUntilOrDiagnose(browser, () => browser.execute(condition, ...args), { timeout: 20000, timeoutMsg });
const openTransactions = async () => {
  await browser.execute(() => [...document.querySelectorAll("nav button")].find((b) => b.textContent.trim() === "Transactions").click());
  await browser.$('input[aria-label="Search description"]').waitForExist({ timeout: 10000 });
};
const rowNames = () => browser.execute(() => [...document.querySelectorAll(".ledger-table-scroll tbody tr[data-payment-row]")].map((r) => r.textContent));
const marks = () => browser.execute(() => document.querySelectorAll('.ledger-table-scroll [aria-label="Has receipts"]').length);
const search = async (text) => browser.$('input[aria-label="Search description"]').setValue(text);
const click = async (selector) => {
  const element = await browser.$(selector);
  await element.waitForClickable({ timeout: 10000 });
  await element.click();
};
const inDialog = async (text) => {
  const button = await (await browser.$(".modal-panel")).$(`button=${text}`);
  await button.waitForClickable({ timeout: 10000 });
  await button.click();
};
const byName = (name) => click(`.modal-panel button[aria-label="${name}"]`);
const openReceipts = async (description) => {
  await chooseRowAction(browser, `button[aria-label='Actions for "${description}"']`, "Receipts");
  await browser.$(".modal-panel").waitForExist({ timeout: 10000 });
};
const closeDialog = async () => {
  await inDialog("Close");
  await browser.$(".modal-panel").waitForExist({ reverse: true, timeout: 10000 });
};
/** The preview is a real picture the page could decode, not just an element. */
const previewDrawn = () => until(() => (document.querySelector(".receipt-preview img")?.naturalWidth ?? 0) > 0, "the receipt should be drawn");
const toggleHasReceipts = async () => {
  await click(".account-filter-toggle=More filters");
  await click("label.more-filters-check input");
  await browser.keys("Escape");
};

try {
  await waitForDataLoaded(browser);
  await browser.setWindowSize(1440, 1000);
  await openTransactions();

  // The filter shows the two seeded rows, each with a paperclip.
  await toggleHasReceipts();
  await until(() => document.querySelectorAll(".ledger-table-scroll tbody tr[data-payment-row]").length === 2, "only the two rows with receipts");
  assert.equal(await marks(), 2);
  await shot("01-has-receipts-filter");

  await openReceipts("Home Depot");
  await byName("View home depot receipt.png");
  await previewDrawn();
  await shot("02-photo-receipt");
  await closeDialog();

  await openReceipts("Costco Wholesale");
  await byName("View warehouse invoice.pdf");
  await previewDrawn();
  await shot("03-pdf-receipt");
  await closeDialog();

  // "Clear filters" on an empty list turns the receipts filter off too.
  await search("no such payee zz");
  await click("button=Clear filters");
  await until(() => document.querySelectorAll(".ledger-table-scroll tbody tr[data-payment-row]").length > 2, "Clear filters shows every row again");

  // Add, be refused a wrong file, save a copy, remove.
  await search("MYSTERY VENDOR");
  await openReceipts("SQ *MYSTERY VENDOR 8841");
  await until(() => document.querySelector(".modal-panel")?.textContent.includes("No receipts yet."), "no receipts at first");
  await stubFilePicker(browser, [notAReceipt, picture]);
  await inDialog("Add receipt");
  await until(() => document.querySelector('.modal-panel [role="alert"]')?.textContent === "That file isn't a JPG, PNG or PDF, so it can't be added.", "a text file is refused");
  await shot("04-refused-file");
  await inDialog("Add receipt");
  await until(() => document.querySelector(".modal-panel .receipt-name")?.textContent === "till slip.png", "the picture is listed");
  await stubSaveDialog(browser, [savedCopy]);
  await byName("Save a copy of till slip.png");
  await browser.waitUntil(() => fs.existsSync(savedCopy), { timeout: 10000, timeoutMsg: "the copy is written" });
  assert.equal(fs.readFileSync(savedCopy).subarray(1, 4).toString(), "PNG");
  await closeDialog();
  assert.equal(await marks(), 1, "the row gained a paperclip");

  await openReceipts("SQ *MYSTERY VENDOR 8841");
  await until(() => document.querySelector(".modal-panel .receipt-name"), "the receipt is listed again");
  // With no picture open the last row's divider would sit just above the footer's own line.
  assert.equal(await browser.execute(() => getComputedStyle(document.querySelector(".receipt-list li:last-child")).borderBottomWidth), "0px");
  await byName("Remove till slip.png");
  await shot("05-remove-question");
  await inDialog("Remove receipt");
  await until(() => document.querySelector(".modal-panel")?.textContent.includes("No receipts yet."), "removed");
  await closeDialog();
  await until(() => document.querySelectorAll('.ledger-table-scroll [aria-label="Has receipts"]').length === 0, "the paperclip goes");

  // A bulk delete that is undone keeps the receipt.
  await search("Costco Wholesale");
  await until(() => Boolean(document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]')), "the Costco row is marked");
  await browser.execute(() => document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]').closest("tr").querySelector('input[type="checkbox"]').click());
  await click("button=Delete selected");
  await click("button=Delete 1");
  await click("button=Undo");
  await until(() => Boolean(document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]')), "Undo brings the row back with its receipt");

  // A delete that stays: the receipt is kept for a day, then goes at the next open.
  await search("Home Depot");
  await chooseRowAction(browser, `button[aria-label='Actions for "Home Depot"']`, "Delete");
  await (await (await browser.$(".row-delete-confirm")).$("button=Delete")).click();
  await until(() => !document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]'), "the deleted row is gone");
  assert.equal(receiptRows().length, 2, "a deleted transaction keeps its receipt");

  const reopen = async (whileClosed) => {
    await app.close();
    whileClosed?.();
    app = await launchApp({ dbDir });
    browser = app.browser;
    await waitForDataLoaded(browser);
    await browser.setWindowSize(1440, 1000);
    await openTransactions();
  };
  await reopen();
  assert.equal(receiptRows().length, 2, "opening again the same day keeps it");
  await reopen(makeDeletionsTwoDaysOld);
  assert.deepEqual(receiptRows(), [["Costco Wholesale", "warehouse invoice.pdf"]]);
  await search("Costco Wholesale");
  await until(() => Boolean(document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]')), "the kept receipt is still marked");

  // The window in a small desktop size and in the other looks.
  await openReceipts("Costco Wholesale");
  await byName("View warehouse invoice.pdf");
  await previewDrawn();
  await browser.setWindowSize(800, 600);
  await shot("06-small-window");
  await closeDialog();
  for (const [label, palette] of [["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await browser.setWindowSize(1440, 1000);
    await chooseStyle(browser, label, palette);
    await openTransactions();
    await search("Costco Wholesale");
    await openReceipts("Costco Wholesale");
    await byName("Remove warehouse invoice.pdf");
    await shot(`07-${palette}`);
    await inDialog("Keep it");
    await closeDialog();
  }

  // A receipt chosen on Add transaction is attached to the new row.
  await search("");
  await click("button*=Add transaction");
  await browser.$(".modal-panel").waitForExist({ timeout: 10000 });
  await (await browser.$('.modal-panel input[placeholder=\'e.g. "Coffee shop"\']')).setValue("Corner stall");
  await (await browser.$(".modal-panel input[data-amount-input]")).setValue("7.50");
  await stubFilePicker(browser, [picture]);
  await inDialog("Add receipt");
  await until(() => document.querySelector(".receipt-picks li span")?.textContent === "till slip.png", "the chosen file is listed");
  await shot("08-add-transaction");
  await (await (await browser.$(".modal-panel")).$('button[type="submit"]')).click();
  await browser.$(".modal-panel").waitForExist({ reverse: true, timeout: 10000 });
  await search("Corner stall");
  await until(() => Boolean(document.querySelector('.ledger-table-scroll [aria-label="Has receipts"]')), "the new row is marked");
  assert.ok(receiptRows().some(([description, name]) => description === "Corner stall" && name === "till slip.png"));
  assert.ok((await rowNames()).length > 0);
  console.log(`PASS receipts (screenshots in ${shotsDir})`);
} finally {
  await app.close();
}
