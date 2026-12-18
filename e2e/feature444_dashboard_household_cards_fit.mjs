// VS-121: with two people and Shared, Budget by person shows every column at its default Size; nothing is off to the side.
import assert from "node:assert/strict";
import { launchApp, waitUntilOrDiagnose } from "./harness.mjs";
import { seedFixture } from "./lib/seed.mjs";

const dbDir = await seedFixture(`
import datetime
first = datetime.date.today().replace(day=1)
cur.execute("INSERT INTO accounts(name,account_type,starting_balance) VALUES('F Checking','checking','9000.00')")
acct = cur.lastrowid
ids = []
for name in ('Alex', 'Jordan'):
    cur.execute("INSERT INTO family_members(name) VALUES(?)", (name,))
    ids.append(cur.lastrowid)
rows = [('Mortgage', '2140.00', None), ('Subscriptions', '100.00', ids[0]), ('Entertainment', '120.00', ids[1])]
for n, (category, amount, member) in enumerate(rows):
    cur.execute("INSERT OR IGNORE INTO categories(name) VALUES(?)", (category,))
    cur.execute("INSERT INTO transactions(account_id,date,description,amount,category,category_source,member_id,fingerprint) VALUES(?,?,?,?,?,'user',?,?)", (acct, first.isoformat(), 'F ' + category, '-' + amount, category, member, f"f-{n}"))
    cur.execute("INSERT INTO budgets(category,period,monthly_amount,budget_group) VALUES(?,?,?,?)", (category, first.strftime('%Y-%m'), amount, 'fixed'))
`);

const app = await launchApp({ dbDir });
const b = app.browser;
const TABLE = '.dashboard-grid > [data-widget-id="household_budget"] .household-table-scroll';
try {
  const result = await b.executeAsync((done) => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    invoke("get_current_generation")
      .then((expectedGeneration) => invoke("set_profile_ui_state", { key: "dashboard_layout", value: JSON.stringify(["household_budget"]), expectedGeneration }))
      .then(() => done(null), (e) => done(String(e)));
  });
  assert.equal(result, null, "the layout should save");
  await b.refresh();
  await waitUntilOrDiagnose(b, () => b.execute((s) => document.querySelectorAll(`${s} tbody tr`).length === 3, TABLE), { timeout: 30000, timeoutMsg: "Budget by person should show its three categories" });
  for (const [w, h] of [[1280, 800], [1440, 1000]]) {
    await b.setWindowSize(w, h);
    await b.pause(300);
    const seen = await b.execute((s) => {
      const region = document.querySelector(s);
      return { heads: [...region.querySelectorAll("thead th")].map((th) => th.textContent.trim()), table: region.scrollWidth, box: region.clientWidth };
    }, TABLE);
    assert.deepEqual(seen.heads, ["Category", "Planned", "Alex", "Jordan", "Shared"]);
    assert.ok(seen.table <= seen.box + 1, `every column should show without scrolling in a ${w}px window (table ${seen.table}px in ${seen.box}px)`);
  }
  console.log("FEATURE 444 PASSED (fit): two people and Shared show without scrolling.");
} finally {
  await app.close();
}
