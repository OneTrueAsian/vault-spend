// E2E test: Accounts marks the accounts that have gone quiet (VS-148).
//
// The Dashboard's To do "Check accounts" row counts everyday accounts (checking, credit) with no
// transaction in 30+ days. This spec makes Joint Checking one of them, then checks that:
//   - the Accounts page puts a "No activity in N days" chip on exactly the accounts the To do row counted;
//   - opening Accounts from that To do row lists only those accounts, says how many, and hides the
//     Property & Valuables card and the Hidden accounts section;
//   - "Show all accounts" brings every account back (the chips stay);
//   - opening Accounts from the sidebar afterwards shows everything again (the idle-only list is not remembered);
//   - in Default, Futuristic and Retro, each in Light and Dark, and at 390 px wide, axe finds no contrast
//     problem in the chip or the note, and the page does not scroll sideways.
//
// Run with: node e2e/run-all.mjs --spec=433

import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { chooseStyle, launchApp, waitForDataLoaded, waitUntilOrDiagnose } from "./harness.mjs";
import { seedHouseholdDatabase } from "./household-demo.mjs";
import { freshTestDbDir } from "./lib/seed.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const AXE = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const shotsDir = process.env.VS_SCREENS_DIR ?? makeTempDir("vaultspend-feature433-");
fs.mkdirSync(shotsDir, { recursive: true });

const dbDir = freshTestDbDir();
await seedHouseholdDatabase(dbDir);
// Joint Checking's last transaction was 45 days ago; every other account keeps its recent activity.
execFileSync("python", [
  "-c",
  `
import sqlite3, sys
con = sqlite3.connect(sys.argv[1])
acct = con.execute("SELECT id FROM accounts WHERE name = 'Joint Checking'").fetchone()[0]
con.execute("UPDATE transactions SET date = date('now', 'localtime', '-45 days') WHERE account_id = ?", (acct,))
con.commit()
`,
  path.join(dbDir, "vaultspend.db"),
]);

const app = await launchApp({ dbDir });
const { browser } = app;

async function settled(read, ok, timeoutMsg, timeout = 15000) {
  let last;
  await waitUntilOrDiagnose(browser, async () => Boolean(ok((last = await read()))), { timeout, timeoutMsg, extra: async () => last });
  return last;
}
const nav = async (id) => (await browser.$(`.nav-item[data-tab=${id}]`)).click();
const setTheme = (theme) =>
  browser.execute((t) => [...document.querySelectorAll('.theme-toggle[aria-label="Theme"] button')].find((e) => e.textContent.trim().toLowerCase() === t)?.click(), theme);
const cards = () => browser.execute(() => [...document.querySelectorAll(".account-card[data-account-id]")].map((c) => ({ name: c.querySelector(".account-card-open")?.textContent, idle: c.querySelector("[data-account-idle]")?.textContent ?? null })));

try {
  await waitForDataLoaded(browser);
  await browser.setWindowSize(1440, 1000);

  // ---- Dashboard To do row, then the idle-only list ------------------------------------------------
  await nav("dashboard");
  const todo = await settled(
    () => browser.execute(() => {
      const row = [...document.querySelectorAll(".todo-row")].find((r) => r.querySelector(".todo-text")?.textContent.includes("no activity"));
      return row ? { count: row.querySelector(".todo-count").textContent, text: row.querySelector(".todo-text").textContent } : null;
    }),
    Boolean,
    "the To do list should have a row about accounts with no activity",
    20000,
  );
  const counted = Number(todo.count);
  assert.ok(counted >= 1, `the To do row should count at least Joint Checking, got ${JSON.stringify(todo)}`);

  await browser.execute(() => [...document.querySelectorAll(".todo-row")].find((r) => r.textContent.includes("no activity")).click());
  await settled(() => browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), Boolean, "Check accounts should open the idle-only Accounts list");
  const idleOnly = await cards();
  assert.equal(idleOnly.length, counted, `the idle-only list should show the ${counted} accounts the To do row counted, got ${JSON.stringify(idleOnly)}`);
  assert.ok(idleOnly.every((c) => c.idle && /^No activity in \d+ days$/.test(c.idle)), `every listed account carries the chip: ${JSON.stringify(idleOnly)}`);
  assert.ok(idleOnly.some((c) => c.name === "Joint Checking" && c.idle === "No activity in 45 days"), `Joint Checking should read 45 days: ${JSON.stringify(idleOnly)}`);
  const note = await browser.execute(() => document.querySelector("[data-idle-only-note]").textContent);
  assert.match(note, new RegExp(`${counted} accounts? with no activity in 30\\+ days`));
  assert.equal(await browser.execute(() => document.querySelectorAll("[data-property-assets], .account-group-hidden").length), 0, "the idle-only list leaves out Property & Valuables and Hidden accounts");
  await browser.saveScreenshot(path.join(shotsDir, "433-idle-only-Default-light.png"));

  // ---- Show all accounts --------------------------------------------------------------------------
  await browser.execute(() => [...document.querySelectorAll("[data-idle-only-note] button")].find((b) => b.textContent === "Show all accounts").click());
  const all = await settled(cards, (c) => c.length > counted, "Show all accounts should list every account");
  assert.equal(await browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), false, "the note goes away with the full list");
  assert.equal(all.filter((c) => c.idle).length, counted, "the chips stay on the idle accounts in the full list");
  await browser.saveScreenshot(path.join(shotsDir, "433-all-accounts-Default-light.png"));

  // ---- The idle-only view is not remembered ---------------------------------------------------------
  await nav("dashboard");
  await browser.execute(() => [...document.querySelectorAll(".todo-row")].find((r) => r.textContent.includes("no activity")).click());
  await settled(() => browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), Boolean, "Check accounts opens the idle-only list again");
  // Clicking the sidebar's Accounts while already on the idle-only list brings every account back too.
  await nav("accounts");
  const sameTab = await settled(cards, (c) => c.length > counted, "Accounts from the sidebar, while already on Accounts, should list everything");
  assert.ok(sameTab.length > counted);
  assert.equal(await browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), false);
  await nav("dashboard");
  await browser.execute(() => [...document.querySelectorAll(".todo-row")].find((r) => r.textContent.includes("no activity")).click());
  await settled(() => browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), Boolean, "Check accounts opens the idle-only list once more");
  await nav("dashboard");
  await nav("accounts");
  const fromSidebar = await settled(cards, (c) => c.length > counted, "Accounts from the sidebar should list everything");
  assert.ok(fromSidebar.length > counted);
  assert.equal(await browser.execute(() => Boolean(document.querySelector("[data-idle-only-note]"))), false);

  // ---- Contrast and phone width in every look -------------------------------------------------------
  const failures = [];
  await browser.execute(AXE);
  for (const [label, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await chooseStyle(browser, label, palette);
    for (const [theme, width] of label === "Default" ? [["light", 1440], ["dark", 1440], ["light", 390]] : [["light", 1440], ["dark", 1440]]) {
      await browser.setWindowSize(width, 1000);
      await setTheme(theme);
      for (const idleView of [true, false]) {
        await nav("dashboard");
        if (idleView) {
          await browser.execute(() => [...document.querySelectorAll(".todo-row")].find((r) => r.textContent.includes("no activity"))?.click());
        } else {
          await nav("accounts");
        }
        await settled(() => browser.execute((want) => Boolean(document.querySelector("[data-account-idle]")) && Boolean(document.querySelector("[data-idle-only-note]")) === want, idleView), Boolean, `${label}/${theme}: expected the ${idleView ? "idle-only" : "full"} Accounts list`);
        await browser.execute(AXE);
        const nodes = await browser.executeAsync(
          (done) =>
            window.axe
              .run({ include: [[".account-card"], ["[data-idle-only-note]"]] }, { runOnly: ["color-contrast"] })
              .then((r) => done(r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")} — ${n.any[0]?.data?.fgColor} on ${n.any[0]?.data?.bgColor} at ${n.any[0]?.data?.contrastRatio}:1`))))
              .catch((e) => done([`axe failed: ${String(e)}`])),
        );
        for (const n of nodes) failures.push(`${label}/${theme}/${width} ${idleView ? "idle-only" : "all"}: ${n}`);
        const overflow = await browser.execute(() => document.querySelector(".main").scrollWidth - document.querySelector(".main").clientWidth);
        if (overflow > 0) failures.push(`${label}/${theme}/${width} ${idleView ? "idle-only" : "all"}: page scrolls sideways by ${overflow}px`);
        await browser.saveScreenshot(path.join(shotsDir, `433-${idleView ? "idle-only" : "all"}-${label}-${theme}-${width}.png`));
      }
    }
  }
  // ---- Group headers at 390 px: a group's total (e.g. "$328,294.51 owed") must stay inside its card ----------------
  for (const [label, palette] of [["Default", "transparent"], ["Futuristic", "futuristic"], ["Retro", "retro"]]) {
    await browser.setWindowSize(1440, 1000);
    await chooseStyle(browser, label, palette);
    for (const theme of ["light", "dark"]) {
      await setTheme(theme);
      for (const idleView of [true, false]) {
        await nav("dashboard");
        if (idleView) {
          await browser.execute(() => [...document.querySelectorAll(".todo-row")].find((r) => r.textContent.includes("no activity"))?.click());
        } else {
          await nav("accounts");
        }
        await settled(() => browser.execute((want) => Boolean(document.querySelector("[data-account-idle]")) && Boolean(document.querySelector("[data-idle-only-note]")) === want, idleView), Boolean, `${label}/${theme}: expected the ${idleView ? "idle-only" : "full"} Accounts list`);
        await browser.setWindowSize(390, 1000);
        await browser.pause(400);
        const spill = await browser.execute(() =>
          [...document.querySelectorAll(".account-group-head")].flatMap((head) => {
            const card = head.getBoundingClientRect();
            const bad = [];
            if (head.scrollWidth > head.clientWidth + 1) bad.push(`${head.textContent.trim().slice(0, 30)} header is wider than its card (${head.scrollWidth} > ${head.clientWidth})`);
            for (const kid of head.children) if (kid.getBoundingClientRect().right > card.right + 1) bad.push(`${kid.textContent.trim().slice(0, 30)} sticks out of its card by ${Math.round(kid.getBoundingClientRect().right - card.right)}px`);
            return bad;
          }),
        );
        for (const s of spill) failures.push(`${label}/${theme}/390 ${idleView ? "idle-only" : "all"}: ${s}`);
        await browser.setWindowSize(1440, 1000);
      }
    }
  }
  assert.deepEqual(failures, [], `contrast and layout failures:\n${failures.join("\n")}`);
  console.log("feature433: idle accounts OK");
} finally {
  await app.close();
}
