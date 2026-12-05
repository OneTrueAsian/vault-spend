// E2E test (VS-165, VS-166, VS-167): Dashboard geometry that jsdom cannot prove.
//   VS-165  a long bank description in Recent transactions stays in its own column (card full width).
//   VS-166  in Customize, each stat tile (and the grip/arrows above it) sits inside the dashed box around the row.
//   VS-167  in Customize, the "What makes up this month's budget alerts" panel does not sit on To do or Insights.
//
// Run with: node e2e/run-all.mjs --spec=436 --concurrency=1

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { chooseMenuOption, launchApp } from "./harness.mjs";
import { seedMainHousehold } from "./lib/practice-data/index.mjs";
import { makeTempDir } from "./lib/tempDir.mjs";

const dbDir = makeTempDir("vaultspend-geometry-");
await seedMainHousehold(dbDir);

// Long bank-style descriptions, the way real imports look. Dated today so they are the newest rows.
const py = `
import sqlite3, datetime
c = sqlite3.connect(r"${path.join(dbDir, "vaultspend.db")}")
cur = c.cursor()
acc = cur.execute("SELECT id FROM accounts WHERE name LIKE '%Check%' LIMIT 1").fetchone()[0]
today = datetime.date.today().isoformat()
rows = [
 ("WITHDRAWAL AMEX EPAYMENT TYPE: ACH PMT ID: XXXXXX0008 DATA: ER AM CO: AMEX EPAYMENT NAME: JOSEPH FAAS %% ACH ECC WEB %% ACH Trace *015570877", "-38.23", "Payment/Credit"),
 ("WITHDRAWAL LMCU MORTGAGE TYPE: PAYMENT ID: *5360 DATA: PAYMENT CO: LMCU MORTGAGE %% ACH ECC PPD %% ACH Trace *670033514", "-12.50", "Mortgage"),
 ("WITHDRAWAL CAPITAL ONE TYPE: ONLINE PMT ID: *4391 CO: CAPITAL ONE NAME: Joseph J Faas %% ACH ECC WEB %% ACH Trace *613639889", "-43.43", "Payment/Credit"),
]
for i, (d, a, cat) in enumerate(rows):
    cur.execute("INSERT INTO transactions (account_id, date, description, amount, category, category_source, fingerprint) VALUES (?,?,?,?,?,?,?)",
                (acc, today, d, a, cat, "user", "vs436-long-%d" % i))
c.commit()
`;
const pyFile = path.join(dbDir, "add-long-rows.py");
fs.writeFileSync(pyFile, py);
execFileSync("python", ["-I", pyFile], { stdio: "inherit" });
fs.rmSync(pyFile);

const app = await launchApp({ dbDir });
const b = app.browser;
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};
const scrollToCenter = (selector) => b.execute((s) => document.querySelector(s)?.scrollIntoView({ block: "center" }), selector);

try {
  await b.setWindowSize(1440, 1000);
  await b.waitUntil(async () => (await b.$$(".recent-transaction")).length > 0, { timeout: 15000, timeoutMsg: "no Recent transactions rows" });
  await b.waitUntil(async () => (await b.$$(".budget-alert-banner")).length > 0, { timeout: 15000, timeoutMsg: "the practice data should show a budget alert banner" });

  await chooseMenuOption(await b.$(".layout-select-toggle"), { label: "Customize" });
  await b.waitUntil(async () => (await b.$$(".dashboard-widget-controls")).length > 0, { timeout: 8000, timeoutMsg: "Customize did not start" });

  // VS-166: every stat tile and its controls sit inside the dashed box around the row.
  const stat = await b.execute(() => {
    const row = document.querySelector(".dashboard-stat-row");
    const box = row.closest(".dashboard-widget-customizing");
    const boxBottom = box.getBoundingClientRect().bottom;
    return {
      tiles: [...row.querySelectorAll(":scope > * > .stat")].map((t) => Math.round(t.getBoundingClientRect().bottom - boxBottom)),
      wrappers: [...row.children].map((w) => Math.round(w.getBoundingClientRect().bottom - boxBottom)),
    };
  });
  check(stat.tiles.length >= 4, `VS-166 found ${stat.tiles.length} stat tiles in Customize`);
  check(stat.tiles.every((d) => d <= 1), `VS-166 each stat tile ends inside the dashed box (overflow px per tile: ${stat.tiles.join(", ")})`);
  check(stat.wrappers.every((d) => d <= 1), `VS-166 each tile wrapper ends inside the dashed box (overflow px: ${stat.wrappers.join(", ")})`);

  // VS-167: open the budget alerts panel while customizing.
  await scrollToCenter(".budget-alert-banner");
  await (await b.$(".budget-alert-banner")).click();
  await b.waitUntil(async () => (await b.$$(".stat-detail-panel")).length > 0, { timeout: 5000, timeoutMsg: "the alerts panel did not open" });
  await b.pause(400); // the panel slides in over 160 ms
  const panel = await b.execute(() => {
    const rect = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    const hit = (a, c) => a.l < c.r - 1 && a.r > c.l + 1 && a.t < c.b - 1 && a.b > c.t + 1;
    const widget = document.querySelector('[data-widget-id="needs_a_look"]');
    const p = rect(widget.querySelector(".stat-detail-panel"));
    const todo = widget.querySelector(".card:has(.todo-list)");
    const insights = widget.querySelector(".card:has(.insights-list)");
    return { onTodo: todo ? hit(p, rect(todo)) : null, onInsights: insights ? hit(p, rect(insights)) : null };
  });
  check(panel.onTodo === false, "VS-167 the alerts panel does not cover the To do card in Customize");
  check(panel.onInsights === false, "VS-167 the alerts panel does not cover the Insights card in Customize");
  // Close it from script: while VS-167 is unfixed the Close button sits under the Insights card and a real click is refused.
  await b.execute(() => document.querySelector(".stat-detail-panel button")?.click());

  // VS-165: take Savings goals off so Recent transactions is a full-width card, then leave Customize.
  await (await b.$('[data-widget-id="goals_overview"] button[aria-label="Remove widget"]')).click();
  await b.execute(() => [...document.querySelectorAll(".dashboard-toolbar button")].find((x) => x.textContent.trim() === "Done")?.click());
  await b.waitUntil(async () => (await b.$$(".dashboard-widget-controls")).length === 0, { timeout: 5000, timeoutMsg: "Customize did not end" });
  await scrollToCenter(".recent-transactions");
  const rows = await b.execute(() =>
    [...document.querySelectorAll(".recent-transaction")].map((r) => {
      const title = r.querySelector(".recent-transaction-info").firstElementChild;
      const t = title.getBoundingClientRect();
      const others = [r.querySelector(".recent-transaction-category"), r.querySelector(".amount-col")].filter(Boolean);
      return {
        text: title.textContent.slice(0, 28),
        onOther: others.some((o) => { const c = o.getBoundingClientRect(); return t.left < c.right - 1 && t.right > c.left + 1 && t.top < c.bottom - 1 && t.bottom > c.top + 1; }),
        inPair: !!r.closest(".dashboard-pair-row"),
      };
    }),
  );
  check(rows.length >= 3 && rows.every((r) => !r.inPair), "VS-165 Recent transactions is a full-width card for this check");
  const bad = rows.filter((r) => r.onOther).map((r) => r.text);
  check(bad.length === 0, `VS-165 no description runs onto the category or amount (${bad.length ? bad.join(" | ") : "none"})`);
} finally {
  await app.close();
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("FEATURE 436 E2E TEST PASSED");
