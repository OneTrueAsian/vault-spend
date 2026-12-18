// VS-118: the Reports cards on the Dashboard, in the real app.
//   - the practice household's Dashboard shows all 14 Reports cards, each with a title, real text and one "Open full report" link
//   - Add widget lists them under "Reports", each marked Added
//   - Customize changes a card's size and switches a card between Summary and Full detail; a restart keeps both
//   - "Open full report" opens Reports on the card's tab with a way back; Back to Dashboard returns, and the sidebar never shows the bar
//   - screenshots (Default, Futuristic, Retro; light and dark; 1280x800 and 800x600), kept with --keep-screens
//
// Run with: node e2e/run-all.mjs --spec=438 --concurrency=1 --keep-screens
// This spec launches the app twice and takes a dozen screenshots; on a slow machine set VAULTSPEND_E2E_SPEC_TIMEOUT_MS=180000.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, launchApp, waitUntilOrDiagnose } from "./harness.mjs";
import { chooseModeUntil } from "./lib/themeMode.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const CARDS = {
  income_summary: "Income, spending and savings rate",
  income_flow: "Where income went",
  categories_by_month: "Categories by month",
  daily_spending: "Daily spending",
  spending_by_member: "Spending by person, over a period",
  spending_by_tag: "Spending by tag",
  net_worth_by_member: "Net worth by person",
  savings_rate_trend: "Savings rate",
  year_by_year: "Year by year",
  comparison_income: "Compare your income",
  comparison_spending: "Compare your spending",
  comparison_savings: "Compare your savings",
  comparison_investments: "Compare your investments",
  comparison_debt: "Compare your debt",
};
const IDS = Object.keys(CARDS);

const dbDir = makeTempDir("vaultspend-reports-cards-");
await seedMainHousehold(dbDir);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature438-");
fs.mkdirSync(shots, { recursive: true });

let app = await launchApp({ dbDir });
const b = () => app.browser;
const card = (id) => `[data-widget-id="${id}"]`;
const nav = async (label) => (await b().$(`.nav-item[aria-label="${label}"]`)).click();
const selected = (id) => b().execute((i) => document.getElementById(i)?.getAttribute("aria-selected") === "true", id);
const exists = (selector) => b().execute((s) => Boolean(document.querySelector(s)), selector);
const until = (condition, timeoutMsg, timeout = 20000) => waitUntilOrDiagnose(b(), condition, { timeout, timeoutMsg });
const scrollTo = (selector, block = "center") => b().execute((s, bl) => document.querySelector(s)?.scrollIntoView({ block: bl }), selector, block);

/** What each Reports card shows right now. */
const readCards = () =>
  b().execute((ids) => ids.map((id) => {
    const el = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
    if (!el) return { id, missing: true };
    const title = el.querySelector(".reports-section-title")?.textContent.trim() ?? "";
    const text = el.innerText;
    const links = [...el.querySelectorAll(".clickable-row .category-link")].filter((l) => l.textContent.includes("Open full report"));
    return { id, title, text, body: text.replace(title, "").replace(/Open full report →/g, "").trim(), links: links.length, mentions: text.split("Open full report").length - 1 };
  }), IDS);
const bar = () => b().execute(() => {
  const el = document.querySelector("[data-dashboard-return]");
  return el ? { text: el.textContent, button: el.querySelector("[data-dashboard-return-back]")?.textContent.trim() } : null;
});

async function openFullReport(id, tab) {
  await nav("Dashboard");
  await until(() => exists(`.dashboard-grid > ${card(id)}`), `the ${id} card should be on the Dashboard`);
  await scrollTo(`${card(id)} .clickable-row`);
  await (await b().$(`${card(id)} .clickable-row`)).click();
  await until(() => selected(`reports-tab-${tab}`), `"Open full report" on ${id} should open Reports on the ${tab} tab`);
}

try {
  // 1. Every card is there, says something, and has exactly one link.
  await until(async () => (await readCards()).every((c) => !c.missing && !/Loading/.test(c.text)), "all 14 Reports cards should be drawn and finished loading", 30000);
  for (const c of await readCards()) {
    assert.ok(c.title.length > 0, `${c.id}: has a title`);
    assert.ok(c.body.length > 0, `${c.id}: has body text`);
    assert.ok(!/NaN|undefined|Loading/.test(c.text), `${c.id}: no NaN, undefined or Loading in: ${c.text}`);
    assert.equal(c.links, 1, `${c.id}: one "Open full report" link`);
    assert.equal(c.mentions, 1, `${c.id}: the words "Open full report" appear once`);
  }
  assert.equal((await readCards()).find((c) => c.id === "net_worth_by_member").title, "Net worth by person");
  assert.ok(await exists(`${card("daily_spending")} [data-daily-grid]`), "the practice data shows Daily spending in full detail");

  // 2. Add widget lists them under Reports, each already added.
  await chooseMenuOption(await b().$(".layout-select-toggle"), { label: "Customize" });
  await until(() => exists(".dashboard-widget-controls"), "Customize should start");
  await (await b().$("button=+ Add widget")).click();
  await until(() => exists('[role="dialog"] .widget-group-title'), "the Add widget dialog should open");
  const listed = await b().execute(() => {
    const title = [...document.querySelectorAll('[role="dialog"] .widget-group-title')].find((t) => t.textContent.trim() === "Reports");
    return title ? [...title.parentElement.querySelectorAll("li")].map((li) => [li.querySelector(".category-manage-name").textContent, li.querySelector("button").textContent.trim()]) : null;
  });
  assert.ok(listed, 'Add widget has a "Reports" group');
  for (const label of Object.values(CARDS)) assert.ok(listed.some(([name, state]) => name === label && state === "Added"), `Add widget lists "${label}" as Added: ${JSON.stringify(listed)}`);
  await b().execute(() => [...document.querySelectorAll('[role="dialog"] button')].find((x) => x.textContent.trim() === "Done")?.click());
  await until(async () => !(await exists('[role="dialog"]')), "the Add widget dialog should close");

  // 3. Size and detail from Customize.
  const size = await b().$(`${card("savings_rate_trend")} button[aria-label^="Size of Savings rate"]`);
  await size.scrollIntoView({ block: "center" });
  await chooseMenuOption(size, { label: "Full width" });
  await until(() => exists(`${card("savings_rate_trend")}[data-card-width="12"]`), "Savings rate should become full width");
  const detailMenu = async () => {
    const menu = await b().$(`${card("daily_spending")} button[aria-label^="Detail of Daily spending"]`);
    await menu.scrollIntoView({ block: "center" });
    return menu;
  };
  const fullText = (await readCards()).find((c) => c.id === "daily_spending").text;
  await chooseMenuOption(await detailMenu(), { label: "Summary" });
  await until(async () => !(await exists(`${card("daily_spending")} [data-daily-grid]`)), "Summary should drop the Daily spending calendar");
  assert.notEqual((await readCards()).find((c) => c.id === "daily_spending").text, fullText, "the Daily spending body changed");
  await chooseMenuOption(await detailMenu(), { label: "Full detail" });
  await until(() => exists(`${card("daily_spending")} [data-daily-grid]`), "Full detail should bring the Daily spending calendar back");
  await chooseMenuOption(await detailMenu(), { label: "Summary" });
  await until(async () => !(await exists(`${card("daily_spending")} [data-daily-grid]`)), "Daily spending should be on Summary again");
  await (await b().$("[data-customize-done]")).click();
  await until(async () => !(await exists(".dashboard-widget-controls")), "Customize should end");

  // 4. A restart keeps the width and the detail, seeded and chosen.
  await app.close();
  app = await launchApp({ dbDir });
  await until(async () => {
    const width = await b().execute(() => document.querySelector('[data-widget-id="savings_rate_trend"]')?.getAttribute("data-card-width"));
    return width === "12" && (await exists(`${card("categories_by_month")} [data-card-detail]`));
  }, "after a restart Savings rate should be full width and Categories by month in full detail");
  assert.equal(await exists(`${card("daily_spending")} [data-daily-grid]`), false, "after a restart Daily spending is still on Summary");

  // 5. Open a full report, come back; the sidebar never carries the bar.
  await openFullReport("categories_by_month", "categories");
  await until(async () => (await bar()) !== null, "the Reports page should show the way back");
  const arrived = await bar();
  assert.match(arrived.text, /You came here from the Dashboard\./);
  assert.equal(arrived.button, "← Back to Dashboard");
  await (await b().$("[data-dashboard-return-back]")).click();
  await until(async () => (await exists(".dashboard-grid")) && !(await exists("[data-dashboard-return]")), "Back to Dashboard should show the Dashboard and drop the bar");

  await openFullReport("comparison_income", "comparisons");
  await nav("Transactions");
  await until(async () => !(await exists("[data-dashboard-return]")), "the bar should go when leaving Reports");
  await nav("Reports");
  await until(() => selected("reports-tab-income"), "the sidebar should open Reports on its first tab");
  assert.equal(await bar(), null, "Reports opened from the sidebar has no Back to Dashboard bar");

  // 6. Screenshots: three styles, light and dark, wide and narrow, with the Reports cards in view.
  const shoot = async (name) => {
    await nav("Dashboard");
    await until(() => exists(`.dashboard-grid > ${card("income_summary")}`), "the Dashboard should show for the screenshot");
    await scrollTo(card("income_summary"), "start");
    await b().pause(300);
    await b().saveScreenshot(path.join(shots, `438-${name}.png`));
  };
  const chooseMode = async (label) => (await b().$(`//div[contains(@class,'sidebar-controls')]//div[@role='group']/button[normalize-space()='${label}']`)).click();
  for (const [style, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await b().setWindowSize(1280, 800);
    await chooseStyle(b(), style, palette);
    for (const [mode, theme] of [["Light", "light"], ["Dark", "dark"]]) {
      await b().setWindowSize(1280, 800);
      await chooseModeUntil(b(), chooseMode, mode, theme);
      await shoot(`${style.toLowerCase()}-${theme}-wide`);
      await b().setWindowSize(800, 600);
      await shoot(`${style.toLowerCase()}-${theme}-narrow`);
    }
  }
  console.log(`FEATURE 438 PASSED: the 14 Reports cards show real figures with one link each, Add widget lists them, size and detail persist across a restart, Open full report and Back to Dashboard work, and the sidebar clears the way back. Screenshots: ${shots}`);
} finally {
  await app.close();
}
