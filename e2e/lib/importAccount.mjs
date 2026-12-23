import { chooseMenuOption, menuOptionLabels } from "../harness.mjs";
import { clickMoreAction } from "./ledgerMenus.mjs";

// "Import transactions" always asks which account the file is from before it opens the file picker
// (src/features/imports/ChooseImportAccountDialog.tsx); it never starts on the account the page is showing.
// The one exception: with a single account there is nothing else to pick, so it is already chosen.
// Specs that start an import through the button answer that question with this.

/** Clicks "Import transactions" and picks `accountName` in the account question. Stops at the file
 * picker (stubbed by `stubFilePicker`), so the caller carries on with whatever the import asks next. */
export async function startImportInto(browser, accountName) {
  await clickMoreAction(browser, "Import transactions");
  const trigger = await browser.$("button[data-import-account]");
  await trigger.waitForDisplayed({ timeout: 10000, timeoutMsg: "the import should ask which account first" });
  const chosen = (await trigger.getAttribute("data-value")) !== "";
  const ready = await (await browser.$("button=Continue")).isEnabled();
  const accounts = chosen ? (await menuOptionLabels(trigger)).filter((label) => label !== "+ New account") : [];
  if (chosen !== ready || (chosen && accounts.length !== 1)) {
    throw new Error(`the account question should start with nothing chosen unless there is only one account (chosen ${chosen}, Continue ${ready}, accounts ${accounts.join(", ")})`);
  }
  await chooseMenuOption(trigger, { label: accountName });
  await (await browser.$("button=Continue")).click();
}
