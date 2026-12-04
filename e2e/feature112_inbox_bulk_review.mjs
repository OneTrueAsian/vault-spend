import assert from "node:assert/strict";
import { launchApp, pickFromMenu, withFocusRetry } from "./harness.mjs";
import { seedFixture } from "./lib/seed.mjs";
import { clickReviewQueue, reviewQueueText } from "./lib/ledgerMenus.mjs";

const dbDir = await seedFixture(`
import datetime
today = datetime.date.today()
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Checking', 'checking', '5000')")
acct = cur.lastrowid
cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES ('Savings', 'savings', '1000')")
for days, desc, amount, category, source, confidence in [
    (1, 'Unknown One', '-10', None, None, None),
    (2, 'Unknown Two', '-20', None, None, None),
    (3, 'Bakery', '-12', 'Dining Out', 'classifier', 0.5),
    (4, 'Netflix', '-15.49', 'Subscriptions', 'user', None),
    (5, 'Netflix', '-15.49', 'Subscriptions', 'user', None),
]:
    day = (today - datetime.timedelta(days=days)).isoformat()
    cur.execute("INSERT INTO transactions (account_id,date,description,amount,category,category_source,confidence,fingerprint) VALUES (?,?,?,?,?,?,?,?)", (acct,day,desc,amount,category,source,confidence,f'{day}|{desc}'))
`);

async function transactions(b) {
  for (const button of await b.$$("nav button")) {
    if ((await button.getText()).trim() === "Transactions") { await button.click(); break; }
  }
  // The page's own buttons sit beside the page title (1.3.0 dropped the top bar).
  await b.$(".page-top .page-actions .import-controls").waitForExist({ timeout: 10000 });
}
let app = await launchApp({ dbDir });
try {
  const b = app.browser;
  await b.setWindowSize(960, 900);
  await transactions(b);
  // With no account menu on the page, Add transaction starts on the everyday account (checking here).
  await (await b.$("button*=Add transaction")).click();
  await b.$(".modal-field .menu-select-toggle").waitForExist({ timeout: 5000 });
  assert.ok(await b.execute(() => [...document.querySelectorAll(".modal-panel .menu-select-toggle")].some((el) => el.textContent.replace("▾", "").trim() === "Checking")));
  await b.keys("Escape");
  await b.waitUntil(
    async () => b.execute(() => !document.querySelector(".modal-panel") && document.activeElement?.textContent?.startsWith("Add transaction")),
    { timeout: 5000, timeoutMsg: "focus should return to the Add transaction button once its modal closes" },
  );
  await clickReviewQueue(b, "[data-inbox-open]");
  await b.$("[data-inbox-bulk]").waitForExist({ timeout: 5000 });
  assert.equal((await b.$$("[data-inbox-row]")).length, 5);
  for (const palette of ['transparent', 'futuristic']) for (const theme of ['light', 'dark']) {
    await b.execute((palette, theme) => { document.documentElement.dataset.palette = palette; document.documentElement.dataset.theme = theme; }, palette, theme);
    // Another spec's window taking focus closes the menu on blur (without handing focus back), so
    // the open, measure, Escape steps retry together when, and only when, the window lost focus.
    let style;
    await withFocusRetry(b, async () => {
      await (await b.$('[data-inbox-row] .inbox-category-trigger')).click();
      await b.waitUntil(async () => b.execute(() => !!document.querySelector('.inbox-category-menu:popover-open')), {
        timeout: 3000,
        timeoutMsg: `the inbox category menu should open in ${palette} ${theme}`,
      });
      style = await b.execute(() => {
        const menu = document.querySelector('.inbox-category-menu');
        const r = menu.getBoundingClientRect();
        return { topLayer: menu.matches(':popover-open'), radius: getComputedStyle(menu).borderRadius,
          visible: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
          nativeSelects: document.querySelectorAll('[data-inbox-list] select, [data-inbox-bulk] select').length };
      });
      await b.keys('Escape');
      await b.waitUntil(async () => !(await b.$('.inbox-category-menu').isExisting()), { timeout: 3000, timeoutMsg: 'Escape should close the inbox category menu' });
      await b.waitUntil(async () => b.execute(() => document.activeElement.classList.contains('inbox-category-trigger')), {
        timeout: 3000,
        timeoutMsg: 'focus should return to the category trigger after Escape',
      });
    });
    assert.deepEqual(style, { topLayer: true, radius: '10px', visible: true, nativeSelects: 0 });
    assert.ok(await b.$('[data-inbox-list]').isExisting(), 'Escape must leave the inbox open');
  }

  await (await b.$('[aria-label^="Select Unknown One on"]')).click();
  await (await b.$('[aria-label^="Select Unknown Two on"]')).click();
  assert.equal(await b.$('[data-inbox-review-selected]').isEnabled(), false);
  await pickFromMenu(b, 'button[aria-label="Category for selected transactions"]', async () => (await b.$('.inbox-category-menu')).$('button*=Groceries'));
  await (await b.$('[data-inbox-review-selected]')).click();
  await b.waitUntil(async () => (await b.$$('[data-inbox-state="done"]')).length === 2, { timeout: 10000 });
  assert.equal((await b.$$('[data-inbox-state="open"]')).length, 3);
  await (await b.$('[data-inbox-close]')).click();
  await b.$('.modal-panel').waitForExist({ reverse: true, timeout: 10000 });
  await b.waitUntil(async () => ((await reviewQueueText(b, '[data-inbox-open]')) ?? '').includes('(3)'), { timeout: 10000 });
  await clickReviewQueue(b, '[data-inbox-open]');
  await b.$('[data-inbox-bulk]').waitForExist({ timeout: 5000 });
  await (await b.$('[aria-label="Select all remaining transactions"]')).click();
  await (await b.$('[data-inbox-review-selected]')).click();
  await b.waitUntil(async () => (await b.$('[data-inbox-summary]').getText()).includes('All 3 reviewed'), { timeout: 10000 });
  await (await b.$('[data-inbox-close]')).click();
  await b.waitUntil(async () => (await reviewQueueText(b, '[data-inbox-open]')) === null, { timeout: 10000, timeoutMsg: 'the inbox entry should go once everything is reviewed' });
} finally { await app.close(); }

// Restart verifies category corrections and flag dismissals were persisted.
app = await launchApp({ dbDir });
try {
  const b = app.browser;
  await transactions(b);
  await b.$('.ledger').waitForExist({ timeout: 10000 });
  assert.equal(await reviewQueueText(b, '[data-inbox-open]'), null);
  const text = await b.$('.ledger').getText();
  assert.equal((text.match(/Netflix/g) ?? []).length, 2, 'bulk review keeps both possible duplicates');
  assert.ok(text.includes('Unknown One') && text.includes('Unknown Two'));
} finally { await app.close(); }
console.log('FEATURE 112 E2E TEST PASSED');
