// Native acceptance for approved Cash Flow, Investments and Household chart details.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { launchApp, chooseStyle, dismissStatusMessages, waitUntilOrDiagnose, reclaimWindowFocus, withFocusRetry } from "./harness.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";
import { uiEnhancementFixture } from "./lib/uiEnhancementFixture.mjs";

const shots = process.env.VS_UI_ENHANCEMENT_SHOTS ?? makeTempDir("vaultspend-chart-details-");
fs.mkdirSync(shots, { recursive: true });
const dbDir = await uiEnhancementFixture();
// Enough categories today for the charts to fold some into "Everything else", however little of this month has passed.
execFileSync("python", ["-c", `import sqlite3, sys
c = sqlite3.connect(sys.argv[1])
member = c.execute("SELECT id FROM family_members WHERE name = 'Jordan'").fetchone()[0]
account = c.execute("SELECT id FROM accounts WHERE account_type = 'checking'").fetchone()[0]
for i in range(12):
    c.execute("INSERT INTO transactions(account_id, date, description, amount, category, category_source, fingerprint, member_id) VALUES(?, date('now', 'localtime'), 'Folding row', '-1.00', ?, 'user', ?, ?)", (account, f'Extra {i}', f'folding-{i}', member))
c.commit()`, path.join(dbDir, "vaultspend.db")]);
const app = await launchApp({ dbDir });
const b = app.browser;
const results = [];
const cards = [
  ["Cash Flow", "[data-cashflow-six-months]", ".stacked-rows-seg"],
  ["Investments", "[data-investments-mix]", ".segment-bar-seg"],
  ["Household", ".household-view > .card:has(.stacked-rows)", ".stacked-rows-seg"],
];
const panel = () => b.execute(() => {
  const p = document.querySelector(".chart-details");
  if (!p) return null;
  const r = p.getBoundingClientRect();
  return { role: p.getAttribute("role"), title: p.querySelector("h3").textContent, text: p.textContent,
    fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
});
// VS-160: a chart's Show values button and the table it reveals, read from the real DOM. Keys go to the focused element,
// so a control is focused first (without scrolling: a scroll closes an open details panel) and Enter is a real key press.
const valuesState = (scope) => b.execute((sc) => {
  const t = document.querySelector(`${sc} .chart-values-toggle`);
  if (!t) return null;
  const w = document.getElementById(t.getAttribute("aria-controls"));
  const r = w.getBoundingClientRect();
  return { label: t.firstChild.textContent, expanded: t.getAttribute("aria-expanded"),
    visibleTable: w.classList.contains("chart-values") && !w.classList.contains("sr-only") && r.width > 0 && r.height > 0,
    fits: r.left >= 0 && r.right <= innerWidth + 1, rows: w.querySelectorAll("tbody tr").length, detailButtons: w.querySelectorAll(".chart-values-detail").length };
}, scope);
const valuesText = (scope) => b.execute((sc) => document.getElementById(document.querySelector(`${sc} .chart-values-toggle`).getAttribute("aria-controls")).textContent, scope);
const waitValues = (scope, expanded, timeoutMsg) => waitUntilOrDiagnose(b, async () => (await valuesState(scope))?.expanded === expanded, { timeoutMsg, extra: () => valuesState(scope) });
const pressEnterOn = (selector) => withFocusRetry(b, async () => {
  await b.execute((s) => document.querySelector(s).focus({ preventScroll: true }), selector);
  assert.equal(await b.execute((s) => document.activeElement === document.querySelector(s), selector), true, `${selector} has keyboard focus`);
  await b.keys("Enter");
});
// Marks the values-table Details button for `title` so it can be focused by selector; false when no row has that title.
const markDetailsButton = (scope, title) => b.execute((sc, t) => {
  document.querySelectorAll("[data-e2e-press]").forEach((e) => e.removeAttribute("data-e2e-press"));
  const el = [...document.querySelectorAll(`${sc} .chart-values .chart-values-detail`)].find((e) => e.querySelector(".sr-only").textContent.trim() === t);
  if (el) el.setAttribute("data-e2e-press", "");
  return !!el;
}, scope, title);
const focusedDetailsTitle = (scope) => b.execute((sc) => {
  const a = document.activeElement;
  return a && a.matches(".chart-values-detail") && document.querySelector(sc).contains(a) ? a.querySelector(".sr-only").textContent.trim() : null;
}, scope);
const waitPanel = (role, timeoutMsg) => waitUntilOrDiagnose(b, async () => (await panel())?.role === role, { timeoutMsg, extra: panel });
try {
  await chooseStyle(b, "Default", "transparent");
  for (const theme of ["light", "dark"]) for (const width of [1440, 720]) {
    await b.setWindowSize(width, 1000);
    await b.execute(t => [...document.querySelectorAll('.theme-toggle[aria-label="Theme"] button')].find(e => e.textContent.trim().toLowerCase() === t).click(), theme);
    for (const [page, scope, segment] of cards) {
      await b.$(`.nav-item[aria-label="${page}"]`).click();
      await b.$(`${scope} ${segment}`).waitForExist({ timeout: 10000 });
      await dismissStatusMessages(b);
      // Spending starts at the track's zero; income ticks use that same origin.
      // A generic centered-button rule must never float a short bar in the middle.
      const geometry = await b.execute(scope => [...document.querySelectorAll(`${scope} .chart-details-track`)].map(track => {
        const bounds = track.getBoundingClientRect();
        const style = getComputedStyle(track);
        const first = track.querySelector('.stacked-rows-seg, .segment-bar-seg');
        const tick = track.querySelector('.stacked-rows-tick');
        const zero = bounds.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        return {
          offset: first ? first.getBoundingClientRect().left - zero : null,
          tickError: tick ? tick.getBoundingClientRect().left - (bounds.left + parseFloat(style.borderLeftWidth)
            + track.clientWidth * parseFloat(tick.style.left) / 100 + parseFloat(getComputedStyle(tick).marginLeft)) : null,
        };
      }), scope);
      assert.ok(geometry.length > 0, `${page}: chart tracks exist`); assert.ok(geometry.some(row => row.offset !== null), `${page}: at least one track has a bar to measure`);
      for (const row of geometry) {
        if (row.offset !== null) assert.ok(Math.abs(row.offset) <= 1, `${page}/${theme}/${width}: spending starts at zero, offset=${row.offset}`); // a month with nothing spent yet (early in a month) draws a track with no bar to measure
        if (row.tickError !== null) assert.ok(Math.abs(row.tickError) <= 1, `${page}: income tick shares the track origin`);
      }
      await b.$(scope).scrollIntoView({ block: "center" });
      await b.saveScreenshot(path.join(shots, `alignment-${page.replaceAll(" ", "-")}-${theme}-${width}.png`));
      // Household's second row omits Rent: it must not use the first legend label.
      const target = `${scope} ${page === "Household" ? ".stacked-rows-row:nth-child(2) " : ""}${segment}`;
      const expected = await b.execute((selector, scope) => {
        const el = document.querySelector(selector), card = document.querySelector(scope);
        const row = el.closest('.stacked-rows-row');
        const person = row?.querySelector('.stacked-rows-label').textContent;
        // A bar with no group names has no Group column; pad it so every row reads group, part, amount.
        const grouped = card.querySelectorAll('.sr-only thead th').length > 2;
        const values = [...card.querySelectorAll('.sr-only tbody tr')].map(r => [...(grouped ? [] : ['']), ...[...r.cells].map(c => c.textContent)]);
        const label = el.closest('button').getAttribute('aria-label');
        const record = values.find(r => (!person || r[0] === person) && r[1] !== 'Total' && label.includes(r[1]));
        return { title: label.replace(/ details$/, ''), record };
      }, target, scope);
      assert.ok(expected.record, "an exact source table entry exists for the actual segment");
      await b.$(target).scrollIntoView({ block: "center" });
      // The income tick can lie over a thin segment's middle (it depends on the month's figures), so aim beside it.
      const xOffset = await b.execute((selector) => {
        const e = document.querySelector(selector), r = e.getBoundingClientRect(), x = r.left + r.width / 2;
        const t = e.closest(".stacked-rows-row")?.querySelector(".stacked-rows-tick")?.getBoundingClientRect();
        if (!t || x < t.left - 1 || x > t.right + 1) return 0;
        return Math.round((t.left - r.left >= r.right - t.right ? (r.left + t.left) / 2 : (t.right + r.right) / 2) - x);
      }, target);
      await b.$(target).moveTo({ xOffset });
      await waitUntilOrDiagnose(b, async () => (await panel())?.title === expected.title, { timeoutMsg: "hover shows section details" });
      assert.ok((await panel()).text.includes(expected.record[2]), "hover contains the exact dollar amount");
      await b.$(target).click({ x: xOffset });
      await b.execute(() => document.querySelector('.page h1').dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
      assert.equal((await panel()).role, "dialog", "click pins details after pointer leaves");
      assert.ok((await panel()).fits, "popover stays inside the viewport");
      await b.saveScreenshot(path.join(shots, `details-${page.replaceAll(" ", "-")}-${theme}-${width}.png`));
      await reclaimWindowFocus(b);
      await b.keys("Escape");
      await waitUntilOrDiagnose(b, async () => !(await panel()), { timeoutMsg: "Escape dismisses details" });
      // Focus and the native Enter key activate the same target.
      await b.execute(s => document.querySelector(s).closest('button').focus(), target);
      await b.keys("Enter");
      assert.equal((await panel()).role, "dialog", "keyboard activation pins details");
      await b.$('.chart-details-close').click();
      assert.equal(await panel(), null);
      // VS-160 Show values, by keyboard. Runs before the tick and folded-group clicks below, which move a row's current
      // point; here the row's track button still names its first segment.
      {
        const where = `${page}/${theme}/${width}`;
        const toggle = `${scope} .chart-values-toggle`;
        let v = await valuesState(scope);
        assert.ok(v, `${where}: a Show values button exists`);
        assert.deepEqual([v.label, v.expanded, v.visibleTable, v.detailButtons], ["Show values", "false", false, 0], `${where}: the values start hidden`);
        const closedRows = v.rows;
        assert.ok(closedRows > 0, `${where}: the hidden table still has its rows`);
        await b.$(toggle).scrollIntoView({ block: "center" });
        await pressEnterOn(toggle);
        await waitValues(scope, "true", `${where}: Enter on Show values opens the table`);
        v = await valuesState(scope);
        assert.equal(v.label, "Hide values", `${where}: the button now reads Hide values`);
        assert.ok(v.visibleTable, `${where}: the table is visible (.chart-values, not .sr-only)`);
        assert.ok(v.fits, `${where}: the visible table fits across the viewport`);
        assert.equal(v.rows, closedRows, `${where}: opening shows the same rows`);
        assert.ok(v.detailButtons > 0, `${where}: the open table has Details buttons`);
        // The first segment's panel and the Details button for that same segment show the same title.
        const segmentTitle = await b.execute((sc) => document.querySelector(`${sc} .chart-details-track`).getAttribute("aria-label").replace(/ details$/, ""), scope);
        await b.$(`${scope} .chart-details-track`).scrollIntoView({ block: "center" });
        await pressEnterOn(`${scope} .chart-details-track`);
        await waitPanel("dialog", `${where}: Enter on the first segment pins its details`);
        assert.equal((await panel()).title, segmentTitle, `${where}: the segment's panel names the segment`);
        await b.keys("Escape");
        await waitUntilOrDiagnose(b, async () => !(await panel()), { timeoutMsg: `${where}: Escape closes the segment's panel` });
        assert.equal(await markDetailsButton(scope, segmentTitle), true, `${where}: the values table has a Details button for "${segmentTitle}"`);
        assert.equal(await b.execute(() => document.querySelector("[data-e2e-press]").firstChild.textContent), "Details", `${where}: the row button reads Details`);
        await b.$("[data-e2e-press]").scrollIntoView({ block: "center" });
        await pressEnterOn("[data-e2e-press]");
        await waitPanel("dialog", `${where}: Enter on a Details button pins the details panel`);
        assert.equal((await panel()).title, segmentTitle, `${where}: the Details button opens the same panel as the segment`);
        await b.keys("Escape");
        await waitUntilOrDiagnose(b, async () => !(await panel()), { timeoutMsg: `${where}: Escape closes the panel opened from Details` });
        assert.equal(await focusedDetailsTitle(scope), segmentTitle, `${where}: focus returns to the Details button`);
        // Hide values closes a panel that was opened from a row button.
        await pressEnterOn("[data-e2e-press]");
        await waitPanel("dialog", `${where}: the Details panel reopens`);
        await pressEnterOn(toggle);
        await waitValues(scope, "false", `${where}: Enter on Hide values closes the table`);
        await waitUntilOrDiagnose(b, async () => !(await panel()), { timeoutMsg: `${where}: Hide values closes the panel opened from a row button`, extra: panel });
        v = await valuesState(scope);
        assert.deepEqual([v.label, v.visibleTable, v.detailButtons], ["Show values", false, 0], `${where}: hidden again`);
        // Open once more for the screenshot and the Hide amounts check.
        await pressEnterOn(toggle);
        await waitValues(scope, "true", `${where}: the table opens again`);
        await b.$(scope).scrollIntoView({ block: "center" });
        await b.saveScreenshot(path.join(shots, `values-${page.replaceAll(" ", "-")}-${theme}-${width}.png`));
        // The Top categories and Allocation donuts: a toggle, and one table row per slice.
        const donut = ".donut-values";
        const donutName = page === "Cash Flow" ? "Top categories" : "Allocation";
        const hasDonut = page !== "Household";
        let slices = 0;
        if (hasDonut) {
          await b.$(page === "Cash Flow" ? "[data-cashflow-tab='one-month']" : "[data-investments-tab='mix']").click();
          await waitUntilOrDiagnose(b, () => b.$(`${donut} .chart-values-toggle`).isDisplayed(), { timeoutMsg: `${where}: the ${donutName} donut shows its Show values button` });
          slices = await b.execute((d) => document.querySelector(d).querySelectorAll("svg circle").length, donut);
          let dv = await valuesState(donut);
          assert.ok(slices > 0, `${where}: the ${donutName} donut has slices`);
          assert.deepEqual([dv.label, dv.visibleTable, dv.rows], ["Show values", false, slices], `${where}: ${donutName} starts hidden with a row per slice`);
          await b.$(`${donut} .chart-values-toggle`).scrollIntoView({ block: "center" });
          await pressEnterOn(`${donut} .chart-values-toggle`);
          await waitValues(donut, "true", `${where}: Enter on the ${donutName} Show values opens its table`);
          dv = await valuesState(donut);
          assert.ok(dv.visibleTable && dv.fits, `${where}: the ${donutName} table is visible and fits`);
          assert.equal(dv.rows, slices, `${where}: ${donutName} has one table row per slice`);
          assert.equal(dv.detailButtons, page === "Cash Flow" ? slices : 0, `${where}: ${donutName} Open buttons only where slices can be opened`);
          await b.saveScreenshot(path.join(shots, `values-${page.replaceAll(" ", "-")}-donut-${theme}-${width}.png`));
          if (page === "Cash Flow") {
            // One Open click: the category spending dialog appears, Escape closes it, and where focus lands is recorded (not asserted).
            await b.$(`${donut} button.chart-values-detail`).scrollIntoView({ block: "center" });
            await b.$(`${donut} button.chart-values-detail`).click();
            await b.$("[data-category-spend-detail]").waitForDisplayed({ timeout: 10000, timeoutMsg: `${where}: the Open button shows the category spending dialog` });
            await b.keys("Escape");
            await waitUntilOrDiagnose(b, async () => !(await b.$("[data-category-spend-detail]").isExisting()), { timeoutMsg: `${where}: Escape closes the category spending dialog` });
            const focusAfter = await b.execute(() => { const a = document.activeElement; return a ? `${a.tagName.toLowerCase()}${a.className ? "." + String(a.className).trim().split(/\s+/).join(".") : ""} "${(a.textContent ?? "").trim().slice(0, 40)}"` : "none"; });
            results.push({ page, theme, width, focusAfterCategoryDialogEscape: focusAfter });
          }
        }
        // Hide amounts: no figure in any visible table.
        await b.$('[data-privacy-toggle]').click();
        for (const sc of hasDonut ? [scope, donut] : [scope]) {
          await waitUntilOrDiagnose(b, async () => { const text = await valuesText(sc); return !/\$\s?\d/.test(text) && text.includes("\u2022\u2022\u2022\u2022"); }, { timeoutMsg: `${where}: ${sc} table has the mask and no figures with Hide amounts on`, extra: () => valuesText(sc) });
          assert.equal((await valuesState(sc)).visibleTable, true, `${where}: ${sc} table stays visible with Hide amounts on`);
        }
        await b.$('[data-privacy-toggle]').click();
        for (const sc of hasDonut ? [donut, scope] : [scope]) {
          await pressEnterOn(`${sc} .chart-values-toggle`);
          await waitValues(sc, "false", `${where}: ${sc} values close again`);
        }
        assert.equal(await panel(), null, `${where}: no details panel is left open`);
      }
      // An income tick and a folded group are additional data targets, not decoration.
      if (page !== "Investments") {
        // Closing Show values shortens the page; let the browser's scroll adjustment settle first, since any scroll closes an open details panel.
        await b.executeAsync((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100))));
        await b.execute(scope => document.querySelector(`${scope} .stacked-rows-tick`).click(), scope);
        assert.match((await panel()).text, /What (came in|they earned)/);
        await b.keys("Escape");
        await b.execute(scope => [...[...document.querySelectorAll(`${scope} .stacked-rows-row`)].find(row => row.querySelector('.stacked-rows-seg')).querySelectorAll('.stacked-rows-seg')].at(-1).click(), scope);
        assert.match((await panel()).text, /Section total: \$/);
        await b.keys("Escape");
      }
      await b.$('[data-privacy-toggle]').click();
      await b.execute(s => document.querySelector(s).click(), target);
      assert.doesNotMatch((await panel()).text, /\$\s?\d/, "hidden amounts stay hidden in newly opened details");
      const attrs = await b.execute(() => [...document.querySelectorAll('.chart-details, .chart-details *, .chart-details-track')].flatMap(e => [...e.attributes].map(a => a.value)));
      assert.ok(attrs.every(x => !/\$\s?\d/.test(x)), "amounts are never stored in attributes");
      await b.$('[data-privacy-toggle]').click();
      assert.equal(await panel(), null, "privacy changes dismiss pinned details");
      results.push({ page, theme, width, amount: expected.record[2] });
    }
  }
  fs.writeFileSync(path.join(shots, "chart-details.json"), JSON.stringify(results, null, 2));
  console.log("FEATURE 414 PASSED: exact chart amounts, hover, click, keyboard, grouped categories, ticks and privacy in both themes at 1440/720; Show values by keyboard, its Details buttons and the donuts' tables.");
} finally { await app.close(); }
