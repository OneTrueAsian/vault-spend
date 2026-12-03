import { withFocusRetry } from "../harness.mjs";

// The Transactions page folds its controls when the ledger is narrower than 850px (windows of about 1100px
// and less, VS-158): review queues move into a "Review (n)" menu, Import / Manage categories / Folder activity
// into a "More" menu, and the filters behind a "Filters" button. These helpers reach a control the way a person
// does at the current width: directly when the layout is wide, through its menu when it is narrow.

// The page first draws the wide layout and switches to the narrow one once its ResizeObserver has measured
// the ledger (src/app/App.tsx), so a control that is only there in one layout can show for a moment and go.
// Waits until the buttons match the ledger's own width.
async function settleLedgerLayout(browser) {
  await browser.waitUntil(
    () =>
      browser.execute(() => {
        const box = document.querySelector(".ledger-table-scroll");
        const more = document.querySelector(".more-menu > button[aria-label='More actions']");
        if (!box || !more) return false;
        const style = getComputedStyle(box);
        const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return (width < 850) === more.textContent.includes("More");
      }),
    { timeout: 10000, interval: 100, timeoutMsg: "the Transactions toolbar should settle on the layout that matches the ledger's width" },
  );
}

const REVIEW_TOGGLE = ".review-menu > button";
const MORE_TOGGLE = ".more-menu > button[aria-label='More actions']";

async function openMenu(browser, toggleSelector) {
  const toggle = await browser.$(toggleSelector);
  await toggle.waitForClickable({ timeout: 10000, timeoutMsg: `${toggleSelector} should be there to open` });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  return toggle;
}

/** Clicks a review queue's control (`[data-inbox-open]`, `[data-needs-category]`, `[data-autolink-review]`,
 * `[data-folder-activity-open]`): the button itself on a wide ledger, its item in the Review menu on a narrow one.
 * The menu is opened again if a re-render (the queues load and update) closed it before the item showed. */
export async function clickReviewQueue(browser, selector) {
  await withFocusRetry(browser, async () => {
    await settleLedgerLayout(browser);
    await browser.waitUntil(
      async () => {
        if (await browser.$(selector).isExisting()) return true;
        const toggle = await browser.$(REVIEW_TOGGLE);
        if (await toggle.isExisting()) {
          if ((await toggle.getAttribute("aria-expanded")) !== "true" && (await toggle.isClickable())) await toggle.click();
        }
        return false;
      },
      { interval: 250, timeout: 10000, timeoutMsg: `${selector} should show, directly or in the Review menu` },
    );
    const item = await browser.$(selector);
    await item.waitForClickable({ timeout: 3000, timeoutMsg: `${selector} should be clickable` });
    await item.click();
  });
}

/** The text of a review queue's control, or null when the ledger offers none (a queue with nothing waiting is not listed). */
export async function reviewQueueText(browser, selector) {
  await settleLedgerLayout(browser);
  if (await browser.$(selector).isExisting()) return browser.$(selector).getText();
  if (!(await browser.$(REVIEW_TOGGLE).isExisting())) return null;
  const toggle = await openMenu(browser, REVIEW_TOGGLE);
  const item = await browser.$(selector);
  const text = (await item.isExisting()) ? await item.getText() : null;
  await toggle.click();
  return text;
}

/** Clicks a toolbar action by its label ("Import transactions", "Manage categories"): the button on a wide ledger, the More menu's item on a narrow one. */
export async function clickMoreAction(browser, label) {
  await withFocusRetry(browser, async () => {
    await settleLedgerLayout(browser);
    const direct = await browser.$(`//div[contains(@class,'import-controls')]/button[normalize-space()='${label}']`);
    if (!(await direct.isExisting())) {
      await openMenu(browser, MORE_TOGGLE);
      const item = await browser.$(`//div[contains(@class,'more-menu-panel')]//button[normalize-space()='${label}']`);
      await item.waitForClickable({ timeout: 3000, timeoutMsg: `"${label}" should be in the More menu` });
      await item.click();
      return;
    }
    await direct.click();
  });
}

/** Opens the filters folded behind the "Filters" button on a narrow ledger; does nothing on a wide one. */
export async function openLedgerFilters(browser) {
  await settleLedgerLayout(browser);
  const toggle = await browser.$("button[aria-controls='ledger-filters-group']");
  if (!(await toggle.isExisting())) return;
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await browser.$("#ledger-filters-group").waitForDisplayed({ timeout: 5000, timeoutMsg: "the Filters button should show the filters" });
}
