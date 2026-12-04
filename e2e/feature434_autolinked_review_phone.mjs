// E2E test: the auto-linked transfers review fits a phone-width window (VS-153).
//
// With "Link matching transfers automatically" on, the Transactions page offers "N auto-linked" and opens a review of every
// pair. At 390 px wide each pair's row (date, account names, amount, Unlink, Looks right) used to overlap itself. This
// spec opens the review in Default, Futuristic and Retro (light) at 390 px and at a desktop width and checks, for every
// pair, that the date, names, amount and buttons do not overlap one another, that nothing sticks out past the dialog,
// and that the dialog does not scroll sideways.
//
// Run with: node e2e/run-all.mjs --spec=434

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chooseStyle, launchApp, waitForDataLoaded, waitUntilOrDiagnose } from "./harness.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature434-");
fs.mkdirSync(shotsDir, { recursive: true });
const dbDir = makeTempDir("vaultspend-feature434-db-");
await seedMainHousehold(dbDir);
const app = await launchApp({ dbDir });
const { browser } = app;

const clickNav = async (label) => {
  for (const item of await browser.$$("nav button")) {
    if ((await item.getText()).trim() === label) {
      await item.click();
      return;
    }
  }
  throw new Error(`no ${label} in the sidebar`);
};

try {
  await waitForDataLoaded(browser);
  await browser.setWindowSize(1440, 1000);

  // Turn automatic linking on (the practice household has matching transfers waiting).
  await clickNav("Settings");
  await waitUntilOrDiagnose(browser, () => browser.execute(() => Boolean([...document.querySelectorAll(".feature-toggle-row")].find((r) => r.textContent.includes("Link matching transfers automatically")))), { timeoutMsg: "Settings should offer automatic transfer linking" });
  await browser.execute(() => {
    const row = [...document.querySelectorAll(".feature-toggle-row")].find((r) => r.textContent.includes("Link matching transfers automatically"));
    if (!row.querySelector("input").checked) row.querySelector("input").click();
  });
  await browser.pause(2500);

  const failures = [];
  for (const [label, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await browser.setWindowSize(1440, 1000);
    await chooseStyle(browser, label, palette);
    for (const width of [1440, 390]) {
      await browser.setWindowSize(1440, 1000);
      await clickNav("Transactions");
      await waitUntilOrDiagnose(browser, () => browser.execute(() => Boolean([...document.querySelectorAll("button")].find((b) => b.textContent.includes("auto-linked")))), { timeout: 20000, timeoutMsg: "Transactions should offer the auto-linked review" });
      await browser.execute(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("auto-linked")).click());
      await browser.$(".modal-panel [data-autolink-row]").waitForExist({ timeout: 10000 });
      await browser.setWindowSize(width, 1000);
      await browser.pause(500);
      const result = await browser.execute(() => {
        const panel = document.querySelector(".modal-panel");
        const p = panel.getBoundingClientRect();
        const rects = (row) =>
          ["transfer-review-when", "transfer-review-what", "transfer-review-amount", "autolink-review-actions"].map((cls) => {
            const el = row.querySelector(`.${cls}`);
            const r = el.getBoundingClientRect();
            return { cls, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
          });
        const overlaps = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        const problems = [];
        const rows = [...document.querySelectorAll("[data-autolink-row]")];
        for (const row of rows) {
          const rs = rects(row);
          for (let i = 0; i < rs.length; i++) {
            if (rs[i].right > p.right + 1 || rs[i].left < p.left - 1) problems.push(`${rs[i].cls} sticks out of the dialog (${Math.round(rs[i].left)}-${Math.round(rs[i].right)} vs ${Math.round(p.left)}-${Math.round(p.right)})`);
            for (let j = i + 1; j < rs.length; j++) if (overlaps(rs[i], rs[j])) problems.push(`${rs[i].cls} overlaps ${rs[j].cls}`);
          }
        }
        // The names and amount themselves must not be clipped by their own box.
        for (const el of document.querySelectorAll("[data-autolink-row] .transfer-review-what, [data-autolink-row] .transfer-review-amount")) {
          if (el.scrollWidth > el.clientWidth + 1) problems.push(`${el.className} is clipped (${el.scrollWidth} > ${el.clientWidth})`);
        }
        return { rows: rows.length, problems, sideways: panel.scrollWidth - panel.clientWidth };
      });
      assert.ok(result.rows >= 1, "the review should list at least one pair");
      for (const prob of result.problems) failures.push(`${label}/${width}: ${prob}`);
      if (result.sideways > 1) failures.push(`${label}/${width}: the dialog scrolls sideways by ${result.sideways}px`);
      await browser.saveScreenshot(path.join(shotsDir, `434-autolinked-${label}-${width}.png`));
      await browser.keys("Escape");
      await browser.pause(300);
    }
  }
  // The Transactions page itself must not scroll sideways at phone width (its sort row used to run past the edge); the
  // table scrolls inside its own box.
  for (const [label, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await browser.setWindowSize(1440, 1000);
    await chooseStyle(browser, label, palette);
    await clickNav("Transactions");
    await browser.$(".ledger-table-scroll").waitForExist({ timeout: 20000 });
    await browser.setWindowSize(390, 1000);
    await browser.pause(500);
    const sideways = await browser.execute(() => {
      const main = document.querySelector(".main");
      return { main: main.scrollWidth - main.clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    if (sideways.main > 1 || sideways.doc > 1) failures.push(`${label}/390: the Transactions page scrolls sideways (main ${sideways.main}px, page ${sideways.doc}px)`);
    // Inside the table's own scroll box every cell must hold its content (the amount and Details used to run into each other).
    const squeezed = await browser.execute(() =>
      [...document.querySelectorAll(".ledger-table-scroll > .ledger tbody tr")]
        .slice(0, 12)
        .flatMap((tr) => [...tr.children].filter((td) => td.scrollWidth > td.clientWidth + 1).map((td) => `${td.className || "cell"} "${td.textContent.trim().slice(0, 14)}" needs ${td.scrollWidth}px in ${td.clientWidth}px`)),
    );
    for (const s of squeezed.slice(0, 4)) failures.push(`${label}/390: a Transactions cell is squeezed: ${s}`);
    await browser.saveScreenshot(path.join(shotsDir, `434-transactions-${label}-390.png`));
  }
  assert.deepEqual(failures, [], `auto-linked review / Transactions phone layout problems:\n${failures.join("\n")}`);
  console.log("feature434: auto-linked review and the Transactions page fit at 390 px and desktop width");
} finally {
  await app.close();
}
