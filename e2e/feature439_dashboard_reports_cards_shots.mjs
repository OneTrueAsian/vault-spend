// VS-118: one screenshot of each of the 14 Reports cards (element screenshots), and checks that no amount in them is split over two lines and that a wide table keeps its first and last column in view.
//   Combinations: Default light, Futuristic dark and Retro light, each at 1280x800 and 800x600 (6 x 14 = 84 shots), plus Daily spending in Summary.
//   The amount check runs in every combination and fails at the end, after all the screenshots are saved, naming each card and value.
//
// Run with: node e2e/run-all.mjs --spec=439 --concurrency=1 --keep-screens
// It saves about 85 screenshots; set VAULTSPEND_E2E_SPEC_TIMEOUT_MS=240000.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseMenuOption, chooseStyle, launchApp, waitUntilOrDiagnose } from "./harness.mjs";
import { keepScreenshot } from "./lib/keepScreens.mjs";
import { chooseModeUntil } from "./lib/themeMode.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const IDS = [
  "income_summary", "income_flow", "categories_by_month", "daily_spending", "spending_by_member", "spending_by_tag", "net_worth_by_member",
  "savings_rate_trend", "year_by_year", "comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt",
];

const dbDir = makeTempDir("vaultspend-reports-shots-");
await seedMainHousehold(dbDir);
const shots = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature439-");
fs.mkdirSync(shots, { recursive: true });

const app = await launchApp({ dbDir });
const b = app.browser;
const card = (id) => `[data-widget-id="${id}"]`;
const nav = async (label) => (await b.$(`.nav-item[aria-label="${label}"]`)).click();
const exists = (selector) => b.execute((s) => Boolean(document.querySelector(s)), selector);
const until = (condition, timeoutMsg, timeout = 20000) => waitUntilOrDiagnose(b, condition, { timeout, timeoutMsg });
const chooseMode = async (label) => (await b.$(`//div[contains(@class,'sidebar-controls')]//div[@role='group']/button[normalize-space()='${label}']`)).click();

/** An element screenshot of one card, kept for --keep-screens the way the harness keeps page screenshots. */
async function shootCard(id, name) {
  const el = await b.$(card(id));
  await el.scrollIntoView({ block: "center" });
  await b.pause(150);
  const file = path.join(shots, `439-card-${name}.png`);
  await el.saveScreenshot(file);
  try { keepScreenshot(file); } catch (e) { console.error(`[keep-screens] could not keep ${file}: ${e.message}`); }
}

/** Every amount (.stat-value, .amount-col) in the 14 cards whose own text runs over more than one line. The element's box is
 * not the measure (a taller neighbour in the same table row stretches it); the lines the text itself is drawn on are. */
const wrappedAmounts = () =>
  b.execute((ids) => {
    const bad = [];
    for (const id of ids) {
      for (const el of document.querySelectorAll(`.dashboard-grid > [data-widget-id="${id}"] :is(.stat-value, .amount-col)`)) {
        const text = el.textContent.trim();
        if (!text || el.tagName === "TH") continue;
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top / 4)));
        if (lines.size > 1) bad.push(`${id}: "${text}" is drawn on ${lines.size} lines`);
      }
    }
    return bad;
  }, IDS);

/** Every table in a scroll frame inside the 14 cards: how wide it is against its frame, and, when it scrolls, whether the
 * first column (the name) and the last (the total) are still in view once scrolled all the way right, and the frame fits its card. */
const scrollingTables = () =>
  b.execute((ids) => {
    const out = [];
    for (const id of ids) {
      const cardEl = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`);
      for (const frame of cardEl.querySelectorAll("[role=region]")) {
        const table = frame.querySelector("table");
        if (!table) continue;
        const scrolls = frame.scrollWidth > frame.clientWidth + 1;
        const info = { id, scrollWidth: frame.scrollWidth, clientWidth: frame.clientWidth, scrolls, problems: [] };
        const f = frame.getBoundingClientRect(), c = cardEl.getBoundingClientRect();
        if (f.right > c.right + 1 || f.left < c.left - 1) info.problems.push("the table frame sticks out of its card");
        const box = (el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { rect: [r.left, r.top, r.width, r.height].map(Math.round), position: cs.position, display: cs.display, width: cs.width, minWidth: cs.minWidth, maxWidth: cs.maxWidth, boxSizing: cs.boxSizing, left: cs.left, overflow: cs.overflow, tableLayout: cs.tableLayout }; };
        const describe = () => {
          const head = table.querySelector("thead tr"), row = table.querySelector("tbody tr");
          const chain = [];
          for (let el = table; el && el !== cardEl.parentElement; el = el.parentElement) { const cs = getComputedStyle(el); chain.push(`${el.tagName.toLowerCase()}.${el.className}: overflow ${cs.overflow}, position ${cs.position}`); }
          return {
            frame: { scrollLeft: frame.scrollLeft, scrollWidth: frame.scrollWidth, clientWidth: frame.clientWidth, rect: [frame.getBoundingClientRect().left, frame.getBoundingClientRect().width].map(Math.round) },
            table: box(table), tableChildren: [...table.children].map((c) => c.tagName), headFirst: head && box(head.firstElementChild), bodyFirst: row && box(row.firstElementChild),
            bodyFirstText: row && row.firstElementChild.textContent, chain,
          };
        };
        info.before = describe();
        if (scrolls) {
          frame.scrollLeft = frame.scrollWidth;
          const row = table.querySelector("tbody tr");
          // Pinned cells cover the figures that scroll under them, so every one must paint a fully opaque colour.
          const seeThrough = [...table.querySelectorAll(":is(thead, tbody, tfoot) tr")].flatMap((tr) => [tr.firstElementChild, tr.lastElementChild])
            .filter((cell) => { const m = getComputedStyle(cell).backgroundColor.match(/rgba?(([^)]*))/); const p = m ? m[1].split(",").map((v) => parseFloat(v)) : []; return p.length < 3 || (p.length === 4 && p[3] < 1); });
          if (seeThrough.length) info.problems.push(`${seeThrough.length} pinned cell(s) are see-through (e.g. "${seeThrough[0].textContent}": ${getComputedStyle(seeThrough[0]).backgroundColor})`);
          const first = row.firstElementChild.getBoundingClientRect(), last = row.lastElementChild.getBoundingClientRect(), fr = frame.getBoundingClientRect();
          if (first.left < fr.left - 1 || first.right > fr.right + 1) info.problems.push("the first column scrolls out of view");
          if (last.right > fr.right + 1 || last.left < fr.left - 1) info.problems.push("the last column is cut off");
          info.after = describe();
          frame.scrollLeft = 0;
        }
        out.push(info);
      }
    }
    return out;
  }, IDS);

const failures = [];
try {
  await until(async () => (await b.execute((ids) => ids.every((id) => { const el = document.querySelector(`.dashboard-grid > [data-widget-id="${id}"]`); return el && !/Loading/.test(el.innerText); }), IDS)), "all 14 Reports cards should be drawn and finished loading", 30000);
  assert.ok(await exists(`${card("daily_spending")} [data-daily-grid]`), "Daily spending is in Full detail for its screenshots");

  for (const [style, palette, mode, theme] of [["Default", "transparent", "Light", "light"], ["Futuristic", "futuristic", "Dark", "dark"], ["Retro", "retro", "Light", "light"]]) {
    await b.setWindowSize(1280, 800);
    await chooseStyle(b, style, palette);
    await chooseModeUntil(b, chooseMode, mode, theme);
    for (const [size, [w, h]] of [["wide", [1280, 800]], ["narrow", [800, 600]]]) {
      await b.setWindowSize(w, h);
      await nav("Dashboard");
      await until(() => exists(`.dashboard-grid > ${card("income_summary")}`), "the Dashboard should show");
      const combo = `${style.toLowerCase()}-${theme}-${size}`;
      for (const line of await wrappedAmounts()) failures.push(`${combo}: ${line}`);
      for (const t of await scrollingTables()) {
        console.log(`[table] ${combo} ${t.id}: scrollWidth ${t.scrollWidth} / clientWidth ${t.clientWidth}${t.scrolls ? " (scrolls)" : ""}`);
        for (const p of t.problems) failures.push(`${combo}: ${t.id}: ${p}`);
        if (t.problems.length) failures.push(`  diagnostics: ${JSON.stringify({ before: t.before, after: t.after })}`);
      }
      for (const id of IDS) await shootCard(id, `${combo}-${id}`);

      if (combo === "default-light-wide") {
        // One look at Daily spending in Summary, then back to Full detail for the rest.
        const setDetail = async (label) => {
          const menu = await b.$(`${card("daily_spending")} button[aria-label^="Detail of Daily spending"]`);
          await menu.scrollIntoView({ block: "center" });
          await chooseMenuOption(menu, { label });
        };
        await chooseMenuOption(await b.$(".layout-select-toggle"), { label: "Customize" });
        await until(() => exists(".dashboard-widget-controls"), "Customize should start");
        await setDetail("Summary");
        await (await b.$("[data-customize-done]")).click();
        await until(async () => !(await exists(".dashboard-widget-controls")) && !(await exists(`${card("daily_spending")} [data-daily-grid]`)), "Daily spending should be on Summary");
        await shootCard("daily_spending", `${combo}-daily_spending-summary`);
        await chooseMenuOption(await b.$(".layout-select-toggle"), { label: "Customize" });
        await until(() => exists(".dashboard-widget-controls"), "Customize should start again");
        await setDetail("Full detail");
        await (await b.$("[data-customize-done]")).click();
        await until(async () => !(await exists(".dashboard-widget-controls")) && (await exists(`${card("daily_spending")} [data-daily-grid]`)), "Daily spending should be back in Full detail");
      }
    }
  }
} finally {
  await app.close();
}

if (failures.length) {
  console.error(`\n${failures.length} problem(s) in the Reports cards (an amount over more than one line, or a table that loses a column):\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`FEATURE 439 PASSED: 85 card screenshots saved in ${shots}; no amount in the 14 Reports cards wraps, and every scrolling table keeps its first and last column in view.`);
