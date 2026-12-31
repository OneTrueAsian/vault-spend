// The practice layer of the main household: every feature's "loose ends" (see COVERAGE.md), added on top of the tidy
// household in the same Python session, so it reuses its accounts (checking, savings, jsav, visa, ...), its date
// helpers (today, month_start, on) and its random seed. Merged from the old `npm run demo` data, the statements demo's
// practice accounts and the 1.3.4 UAT rows. Every account's balance still comes only from its own rows.
export const PRACTICE_PY = String.raw`
# ---------------------------------------------------------------------------
# Practice layer
# ---------------------------------------------------------------------------
def days_ago(n):
    return today - datetime.timedelta(days=n)

# A second person, Alex, who earns the ACME pay and buys the fuel, so per-person views show two people plus Shared.
# (The tidy household keeps Jordan alone: specs check its one-person layout.)
cur.execute("INSERT INTO family_members (name) VALUES ('Alex')")
alex = cur.lastrowid
cur.execute("UPDATE transactions SET member_id = ? WHERE description IN ('ACME CORP PAYROLL', 'Shell Oil')", (alex,))

# Rows a rule sorted ("Set by: Rule"). The Shell Oil rule itself is added below; Netflix has no rule left, as
# if one was deleted after it ran, so the Rules list still has only one entry to practise on.
cur.execute("UPDATE transactions SET category_source = 'rule' WHERE description IN ('Shell Oil', 'Netflix')")

pfp = [0]
def ptx(acc, date, desc, amt, cat, source="user", member=None, confidence=None):
    if date is None:
        return None
    pfp[0] += 1
    cur.execute("INSERT INTO transactions (account_id, date, description, amount, category, category_source, confidence, fingerprint, member_id) VALUES (?,?,?,?,?,?,?,?,?)",
                (acc, date.isoformat(), desc, f"{amt:.2f}", cat, (source if cat else None), confidence, f"practice-{pfp[0]}", member))
    return cur.lastrowid

def link(out_id, in_id, auto=0, reviewed=1):
    if out_id and in_id:
        cur.execute("INSERT INTO transfer_links (out_transaction_id, in_transaction_id, auto, reviewed) VALUES (?,?,?,?)", (out_id, in_id, auto, reviewed))

for name in ("Savings Goal", "Gifts", "Pet Care", "Medical", "Health", "Household", "Rent"):
    cur.execute("INSERT OR IGNORE INTO categories (name) VALUES (?)", (name,))

# Possible transfers to review: the monthly savings move as an ordinary category, unlinked, this month and last.
for back in (1, 0):
    ptx(checking, on(back, 2), "Transfer to Savings", -500.00, "Savings Goal")
    ptx(savings, on(back, 2), "Transfer from Checking", 500.00, "Savings Goal")

# Too far apart to be suggested (10 days): link these two by hand.
ptx(checking, days_ago(12), "Venmo to Sam", -120.00, "Gifts")
ptx(savings, days_ago(2), "Zelle from Sam", 120.00, "Gifts")

# Auto-linking: one link the app made that is waiting for review; an ambiguous move (one out, two deposits) that
# stays a suggestion; and an outgoing move whose deposit has not arrived yet.
link(ptx(checking, days_ago(5), "Move to Jordan's Savings", -350.00, "Transfer"),
     ptx(jsav, days_ago(5), "From Joint Checking", 350.00, "Transfer", member=jordan), auto=1, reviewed=0)
ptx(checking, days_ago(9), "Holiday Fund Transfer", -250.00, "Savings Goal")
ptx(savings, days_ago(9), "Holiday Fund Deposit", 250.00, "Savings Goal")
ptx(savings, days_ago(8), "Holiday Fund Deposit Copy", 250.00, "Savings Goal")
ptx(checking, days_ago(1), "Car Fund Transfer", -180.00, "Savings Goal")

# Categorizing: uncategorized rows, three identical trios for "apply to similar", a large charge and a duplicate pair.
ptx(checking, days_ago(6), "SQ *MYSTERY VENDOR 8841", -42.10, None)
ptx(checking, days_ago(4), "PAYPAL *INST XFER", -88.00, None)
for n, d in enumerate((9, 5, 1)):
    ptx(visa, days_ago(d), "Ferrywood Coffee", -round(4.2 + n * 0.35, 2), None)
for n, d in enumerate((8, 3, 0)):
    ptx(visa, days_ago(d), "Corner Cart", -round(3.0 + n * 0.10, 2), None)
for n, d in enumerate((7, 4, 1)):
    ptx(visa, days_ago(d), "Lunch Truck", -round(9.0 + n * 0.25, 2), None)
home_depot = ptx(visa, days_ago(12), "Home Depot", -412.30, "Shopping")
ptx(visa, days_ago(2), "Chipotle", -14.25, "Dining Out")
ptx(visa, days_ago(2), "Chipotle", -14.25, "Dining Out")

# Review inbox: a shaky auto-category and a merchant the history can suggest for.
ptx(visa, days_ago(2), "Local Bakery Co", -11.50, "Dining Out", source="classifier", confidence=0.55)
ptx(visa, days_ago(1), "STARBUCKS #1042 SEATTLE", -6.75, None)

# A split purchase, tags and a note.
costco = ptx(checking, days_ago(6), "Costco Wholesale", -186.40, "Groceries")
if costco:
    for cat, amt, note in (("Groceries", "-120.40", None), ("Household", "-66.00", "Paper towels and cleaning")):
        cur.execute("INSERT INTO transaction_splits (transaction_id, category, amount, note) VALUES (?,?,?,?)", (costco, cat, amt, note))
    cur.execute("INSERT INTO transaction_tags (transaction_id, tag) VALUES (?, 'bulk buy')", (costco,))
# A third tag with more than one spending row, in earlier months, so Spending by tag has a real list to show.
for back, desc, amt in ((40, "Pizza Palace", 38.50), (70, "Family Bowling", 52.00), (100, "Birthday Cake Shop", 27.25)):
    party = ptx(checking, days_ago(back), desc, -amt, "Gifts")
    if party:
        cur.execute("INSERT INTO transaction_tags (transaction_id, tag) VALUES (?, 'family night')", (party,))

# An account that has gone quiet.
cur.execute("INSERT INTO accounts (name, account_type, starting_balance, institution, mask) VALUES ('Old Checking', 'checking', '300.00', 'Regional Bank', '0912')")
ptx(cur.lastrowid, days_ago(60), "Dormant Deposit", 25.00, "Income")

# Bills: one whose price went up, one missed, one due yesterday and not posted yet, one steady.
def add_months(d, n):
    total = d.year * 12 + d.month - 1 + n
    y, m = divmod(total, 12)
    m += 1
    leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
    dim = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    return datetime.date(y, m, min(d.day, dim))

def step_month(d):
    # Mirrors the backend's add_one_month: same day next month, walking back if it doesn't exist.
    y, m = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
    for back in range(4):
        try:
            return datetime.date(y, m, d.day - back)
        except ValueError:
            pass

def bill(merchant, category, stored_amount, days_since_last_due, description, charges):
    anchor = add_months(today - datetime.timedelta(days=days_since_last_due), -3)
    cur.execute("INSERT INTO recurring (merchant, category, amount, cadence, anchor_date, account_id) VALUES (?,?,?,?,?,?)",
                (merchant, category, stored_amount, "monthly", anchor.isoformat(), checking))
    dues, d = [], anchor
    while d <= today:
        dues.append(d)
        d = step_month(d)
    for i, due in enumerate(reversed(dues)):
        if i in charges:
            ptx(checking, due, description, -charges[i], category)

bill("Hulu", "Subscriptions", "-14.99", 2, "HULU 877-8244858", {0: 17.99, 1: 14.99, 2: 14.99, 3: 14.99})
bill("Peak Climbing Gym", "Subscriptions", "-32.00", 20, "PEAK CLIMBING GYM", {1: 32.00, 2: 32.00, 3: 32.00})
bill("CloudBox Storage", "Subscriptions", "-9.99", 1, "CLOUDBOX STORAGE 8005551234", {1: 9.99, 2: 9.99, 3: 9.99})
bill("Trash & Recycling", "Utilities", "-41.20", 6, "CITY TRASH & RECYCLING", {0: 41.20, 1: 41.20, 2: 41.20, 3: 41.20})

# Trials and renewals: a free trial about to end, a membership still to cancel (with notice), and one
# confirmed canceled that was charged again afterwards.
bill("Meal Kit Box", "Dining Out", "-24.00", 2, "MEAL KIT BOX", {0: 24.00, 1: 24.00, 2: 24.00})
def renewal(merchant, status, trial=None, notice=None, remind=None, url=None, note=None, canceled_on=None):
    cur.execute("UPDATE recurring SET status = ? WHERE merchant = ?", (status, merchant))
    cur.execute("INSERT INTO recurring_details (recurring_id, trial_ends_on, notice_days, remind_days, cancel_url, note, cancel_confirmed_on)"
                " SELECT id, ?, ?, ?, ?, ?, ? FROM recurring WHERE merchant = ?",
                (trial, notice, remind, url, note, canceled_on, merchant))
renewal("Netflix", "keep", trial=(today + datetime.timedelta(days=5)).isoformat(), remind=3,
        url="https://www.netflix.com/cancelplan")
renewal("Iron Works Gym", "cancelling", notice=10, remind=5, note="Cancel at the front desk, or by email.")
renewal("Meal Kit Box", "canceled", canceled_on=(today - datetime.timedelta(days=20)).isoformat())

# Budget: Household rolls its unspent money forward; Dining Out warns at 90% this month; Pet Care has spending but
# no budget line (for suggested amounts); last month has two overspent categories and two uncategorized rows.
cur.execute("UPDATE budgets SET rollover_enabled = 1 WHERE category = 'Household'")
cur.execute("UPDATE budgets SET cap_enabled = 1 WHERE category = 'Dining Out' AND period = ?", (month_start(0).strftime("%Y-%m"),))
for back, amount in ((3, 71.25), (2, 88.00), (1, 62.50)):
    ptx(visa, on(back, 18), "Pet Supplies Plus", -amount, "Pet Care")
ptx(visa, on(1, 16), "Big Box Outlet", -310.00, "Shopping")
ptx(visa, on(1, 19), "Prime Steakhouse", -145.00, "Dining Out")
ptx(checking, on(1, 10), "SQ *POP-UP MARKET", -18.40, None)
ptx(visa, on(1, 17), "VENMO CASHOUT", -60.00, None)

# The 1.3.4 UAT rows: a one-off medical bill, a reimbursed work dinner and its repayment (all marked Exclude from
# budget), a linked transfer, and last month's water heater (marked), with a Medical budget this month.
this_first = month_start(0)
ptx(checking, this_first, "UAT Pharmacy", -40.00, "Medical")
uat_marked = [
    ptx(checking, this_first, "UAT City Hospital ER bill", -1850.00, "Medical"),
    ptx(checking, this_first, "UAT Client dinner (work)", -240.00, "Dining Out"),
    ptx(checking, this_first, "UAT Employer reimbursement", 240.00, "Income"),
    ptx(checking, month_start(1).replace(day=14), "UAT Water heater replacement", -400.00, "Household"),
]
for tid in uat_marked:
    cur.execute("UPDATE transactions SET excluded_from_budget = 1 WHERE id = ?", (tid,))
cur.execute("UPDATE transactions SET notes = 'Client dinner, paid back by my employer' WHERE id = ?", (uat_marked[1],))
cur.execute("INSERT INTO transaction_tags (transaction_id, tag) VALUES (?, 'work')", (uat_marked[1],))
cur.execute("INSERT INTO transaction_tags (transaction_id, tag) VALUES (?, 'work')", (uat_marked[2],))
link(ptx(checking, this_first, "UAT Move to savings", -300.00, "Transfer"),
     ptx(savings, this_first, "UAT Move from checking", 300.00, "Transfer"))
cur.execute("INSERT OR REPLACE INTO budgets (category, period, monthly_amount, budget_group) VALUES ('Medical', ?, '500.00', 'flexible')", (this_first.strftime("%Y-%m"),))

# Matching (VS-176): an entry added by hand that is still waiting for the bank; 13-match-what-you-added.csv has its
# posted row.
cur.execute("UPDATE transactions SET awaiting_bank = 1 WHERE id = ?", (ptx(checking, days_ago(2), "Coffee with Sam", -6.50, "Dining Out"),))

# Receipts (VS-47): a made-up photo on the Home Depot charge and a made-up PDF on the Costco split.
import hashlib, struct, zlib

# A small 5x7 lettering, one number per row, so the picture reads as a till receipt without an imaging library.
GLYPHS = {
    "A": (14,17,17,31,17,17,17), "B": (30,17,17,30,17,17,30), "C": (14,17,16,16,16,17,14), "D": (30,17,17,17,17,17,30),
    "E": (31,16,16,30,16,16,31), "H": (17,17,17,31,17,17,17), "I": (14,4,4,4,4,4,14), "K": (17,18,20,24,20,18,17),
    "L": (16,16,16,16,16,16,31), "M": (17,27,21,21,17,17,17), "N": (17,25,21,19,17,17,17), "O": (14,17,17,17,17,17,14),
    "P": (30,17,17,30,16,16,16), "R": (30,17,17,30,20,18,17), "S": (15,16,16,14,1,1,30), "T": (31,4,4,4,4,4,4),
    "U": (17,17,17,17,17,17,14), "V": (17,17,17,17,17,10,4), "W": (17,17,17,21,21,21,10), "X": (17,17,10,4,10,17,17),
    "Y": (17,17,10,4,4,4,4),
    "0": (14,17,19,21,25,17,14), "1": (4,12,4,4,4,4,14), "2": (14,17,1,2,4,8,31), "3": (31,2,4,2,1,17,14),
    "4": (2,6,10,18,31,2,2), "5": (31,16,30,1,1,17,14), "6": (6,8,16,30,17,17,14), "7": (31,1,2,4,8,8,8),
    "8": (14,17,17,14,17,17,14), "9": (14,17,17,15,1,2,12), ".": (0,0,0,0,0,12,12), "-": (0,0,0,31,0,0,0),
}
# The item prices add up to the charge it is attached to.
RECEIPT_LINES = ("      HOME DEPOT", "   PRACTICE RECEIPT", "----------------------", "LUMBER          186.40",
                 "DECK SCREWS      38.90", "PORCH PAINT     142.00", "BRUSHES          45.00", "----------------------",
                 "TOTAL           412.30", "", "      THANK YOU")

def receipt_png(width=440, height=470):
    scale = 3
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        line, dy = divmod(y - 40, 36)
        text = RECEIPT_LINES[line] if 0 <= line < len(RECEIPT_LINES) and dy < 7 * scale else ""
        for x in range(width):
            column, dx = divmod(x - 22, 18)
            glyph = GLYPHS.get(text[column]) if 0 <= column < len(text) and dx < 5 * scale else None
            rows.append(40 if glyph and glyph[dy // scale] >> (4 - dx // scale) & 1 else 250)
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 0, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")

def receipt_pdf():
    draw = "BT /F1 18 Tf 30 350 Td (PRACTICE WAREHOUSE) Tj 0 -40 Td /F1 12 Tf (Groceries   120.40) Tj 0 -20 Td (Household    66.00) Tj 0 -30 Td (Total       186.40) Tj ET"
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
               "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
               "<< /Length %d >>\nstream\n%s\nendstream" % (len(draw), draw), "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out = "%PDF-1.4\n"
    offsets = []
    for n, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += "%d 0 obj\n%s\nendobj\n" % (n, body)
    table = len(out)
    out += "xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1) + "".join("%010d 00000 n \n" % o for o in offsets)
    out += "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, table)
    return out.encode("ascii")

def receipt(txn, name, kind, content):
    if txn:
        cur.execute("INSERT INTO receipts (transaction_id, name, kind, byte_size, sha256, added_at) VALUES (?,?,?,?,?,?)",
                    (txn, name, kind, len(content), hashlib.sha256(content).hexdigest(), today.isoformat() + " 09:00:00"))
        cur.execute("INSERT INTO receipt_contents (receipt_id, content) VALUES (?,?)", (cur.lastrowid, content))

receipt(home_depot, "home depot receipt.png", "png", receipt_png())
receipt(costco, "warehouse invoice.pdf", "pdf", receipt_pdf())

# Goals: on track, behind, one without an account, one that follows an account's balance, and a sinking fund.
def bucket(name, target, tdate, acc, sinking=None):
    cur.execute("INSERT INTO buckets (name, target_amount, target_date, account_id, sinking_amount) VALUES (?,?,?,?,?)", (name, target, tdate, acc, sinking))
    return cur.lastrowid
b1 = bucket("Emergency Fund", "15000.00", None, savings)
b2 = bucket("Japan Trip", "5000.00", (today + datetime.timedelta(days=200)).isoformat(), savings)
b3 = bucket("New Laptop", "1800.00", (today + datetime.timedelta(days=90)).isoformat(), None)
b4 = bucket("Holiday Gifts", "900.00", (today + datetime.timedelta(days=150)).isoformat(), None)
bucket("Car Registration", "180.00", add_months(today, 8).isoformat(), None, "15.00")
for b, amts in [(b1, [1500, 500, 500, 750, 500, 500]), (b2, [400, 400, 600, 300]), (b3, [250, 250]), (b4, [200, 200, 200])]:
    for i, a in enumerate(amts):
        cur.execute("INSERT INTO bucket_contributions (bucket_id, date, amount) VALUES (?,?,?)", (b, month_start(len(amts) - i).isoformat(), f"{a:.2f}"))
cur.execute("INSERT INTO buckets (name, target_amount, account_id, tracks_account) VALUES ('Down Payment', '25000.00', ?, 1)", (savings,))

# Reconciliation practice: a statement ending balance of $2,896.60 covers the first four rows.
cur.execute("INSERT INTO accounts (name, account_type, starting_balance, institution, mask) VALUES ('Statement Checking', 'checking', '2000.00', 'Harbor Credit Union', '7742')")
statement = cur.lastrowid
for days, desc, amt, cat in ((28, "Payroll Deposit", 1500.00, "Income"), (24, "Landlord Payment", -420.00, "Rent"),
                             (20, "Grocery Mart", -63.40, "Groceries"), (15, "Electric Co", -120.00, "Utilities"),
                             (9, "Pharmacy", -45.25, "Health"), (3, "Gas & Go", -80.00, "Gas")):
    ptx(statement, days_ago(days), desc, amt, cat)

# Statement-file practice accounts (their PDFs are in files/, see files.mjs). No categories: the app suggests them.
def plain(name, typ, start):
    cur.execute("INSERT INTO accounts (name, account_type, starting_balance) VALUES (?,?,?)", (name, typ, start))
    return cur.lastrowid
practice = plain("Practice Checking", "checking", "1000.00")
ptx(practice, on(2, 5), "Coffee Shop", -50.00, None)
ptx(practice, on(2, 12), "Gas Station", -30.00, None)
plain("Riverbend Checking", "checking", "0.00")
plain("Corner Credit Union", "checking", "0.00")
harbor = plain("Harborview Brokerage", "investment", "0.00")
ptx(harbor, on(2, 2), "Deposit from bank", 1000.00, None)
cur.execute("INSERT INTO holdings (account_id, symbol, name, shares, price, cost_basis, asset_class) VALUES (?, 'QQQZ', 'NASDAQ TRACKER FUND', '10', '300.25', '3000.00', 'US Stocks')", (harbor,))
rewards = plain("Rewards Card", "credit", "0.00")
ptx(rewards, on(2, 6), "Grocery Market", -64.10, None)
ptx(rewards, on(2, 14), "Streaming Service", -12.99, None)
ptx(rewards, on(2, 21), "Fuel Stop", -38.40, None)

# Investments: accumulation and projection (a Roth with a missed month and a withdrawal; two 529s with plans; a
# brokerage with holdings but no deposits), allocation targets, and value history.
def inv(name, inst, mask):
    cur.execute("INSERT INTO accounts (name, account_type, starting_balance, institution, mask) VALUES (?,?,?,?,?)", (name, "investment", "0.00", inst, mask))
    return cur.lastrowid
sroth = inv("Sample Roth IRA", "Fidelity", "8822")
sam529 = inv("Sam's 529", "Vanguard", "5529")
alex529 = inv("Alex's 529", "Vanguard", "5530")
fid = inv("Fidelity Brokerage", "Fidelity", "3307")
for back in range(13, -1, -1):
    if back != 5:
        ptx(sroth, month_start(back), "Roth contribution", 450.00, "Transfer")
ptx(sroth, month_start(3).replace(day=12), "Roth withdrawal", -310.00, "Transfer")
for back in range(14, -1, -1):
    ptx(sam529, month_start(back), "529 contribution - Sam", 275.00, "Transfer")
for back in range(8, -1, -1):
    ptx(alex529, month_start(back), "529 contribution - Alex", 225.00, "Transfer", member=alex)
for acc, sym, name, sh, price, basis, cls in [
    (sroth, "VTI", "Vanguard Total Stock Market ETF", "20", "296.40", "5400.00", "US Stock"),
    (sroth, "VXUS", "Vanguard Total International", "30", "68.15", "1900.00", "Intl Stock"),
    (sam529, "VTI", "Vanguard Total Stock Market ETF", "10", "296.40", "2500.00", "US Stock"),
    (sam529, "BND", "Vanguard Total Bond Market", "25", "73.20", "1800.00", "Bond"),
    (alex529, "BND", "Vanguard Total Bond Market", "20", "73.20", "1400.00", "Bond"),
    (alex529, "VTI", "Vanguard Total Stock Market ETF", "4", "296.40", "1000.00", "US Stock"),
    (fid, "VTI", "Vanguard Total Stock Market ETF", "48", "296.40", "11040.00", "US Stock"),
    (fid, "BND", "Vanguard Total Bond Market", "40", "73.20", "3100.00", "Bond"),
]:
    cur.execute("INSERT INTO holdings (account_id, symbol, name, shares, price, cost_basis, asset_class) VALUES (?,?,?,?,?,?,?)",
                (acc, sym, name, sh, price, basis, cls))
for acc, now_value in ((sroth, 20 * 296.40 + 30 * 68.15), (sam529, 10 * 296.40 + 25 * 73.20)):
    for i in range(30, 0, -1):
        value = now_value * (0.95 + 0.0017 * (30 - i)) + 35 * ((i * 5) % 7 - 3)
        cur.execute("INSERT INTO account_value_snapshots (account_id, date, value) VALUES (?,?,?)", (acc, days_ago(i).isoformat(), f"{value:.2f}"))
first_of_this_month = today.replace(day=1)
cur.execute("INSERT INTO investment_plans (account_id, monthly_contribution, annual_return_pct, withdraw_date, withdraw_years) VALUES (?,?,?,?,?)",
            (sam529, None, "6", add_months(first_of_this_month, 84).isoformat(), 4))
cur.execute("INSERT INTO investment_plans (account_id, monthly_contribution, annual_return_pct, withdraw_date, withdraw_years) VALUES (?,?,?,?,?)",
            (alex529, None, "7", add_months(first_of_this_month, 132).isoformat(), None))
for cls, pct in (("US Stock", "55"), ("Intl Stock", "20"), ("Bond", "25")):
    cur.execute("INSERT INTO allocation_targets (asset_class, percent) VALUES (?, ?)", (cls, pct))
total = sum(float(s) * float(p) for s, p in cur.execute("SELECT shares, price FROM holdings").fetchall())
for i in range(24, 0, -1):
    value = total * (0.93 + 0.0030 * (24 - i)) + 90 * ((i * 7) % 5 - 2)
    cur.execute("INSERT INTO portfolio_snapshots (date, value) VALUES (?, ?)", (days_ago(i).isoformat(), f"{value:.2f}"))

# A categorization rule (Ferrywood Coffee is left for making one in the rules walk-through).
cur.execute("INSERT INTO rules (pattern, category) VALUES ('Shell Oil', 'Gas')")

# Opt-in features on, so each shows with its data.
cur.execute("""INSERT INTO app_settings (id, budget_exclusion_enabled, auto_link_transfers, safe_to_spend_enabled, envelope_caps_enabled, rollover_enabled)
               VALUES (1, 1, 1, 1, 1, 1)
               ON CONFLICT(id) DO UPDATE SET budget_exclusion_enabled = 1, auto_link_transfers = 1, safe_to_spend_enabled = 1,
                                             envelope_caps_enabled = 1, rollover_enabled = 1""")

# VS-121: and the four new Budget and Recurring cards; their figures come from the budgets and recurring rows above.
# VS-120: the Dashboard also shows the seven Investments cards (Accumulation & projection at Full detail), and the Growth
# calculator has saved figures (starting balance left to follow the portfolio).
# VS-119: the Dashboard also shows the seven Cash Flow cards, and every card and loan account has a minimum payment
# saved, as if typed on Cash Flow's Debt payoff tab, so the Debt payoff card shows a plan.
# VS-118: the Dashboard shows the Reports cards (two at Full detail), and the comparison setup is saved so the five
# Compare cards show figures (the balance ones need the confirmations below). Spending, people and tags come from the rows above. Owner age 42, income typed by hand.
import json
cur.execute("INSERT OR REPLACE INTO profile_ui_state (key, value) VALUES ('dashboard_layout', ?)", (json.dumps([
    "safe_to_spend", "stat_net_worth", "stat_cash", "stat_debt", "stat_investments", "needs_a_look", "insights", "runway",
    "net_worth_trend", "spending_this_month", "month_budget", "upcoming_bills", "recent_transactions", "goals_overview",
    "income_summary", "income_flow", "categories_by_month", "daily_spending", "spending_by_member", "spending_by_tag",
    "savings_rate_trend", "year_by_year", "net_worth_by_member",
    "comparison_income", "comparison_spending", "comparison_savings", "comparison_investments", "comparison_debt",
    "six_months", "cash_forecast", "income_vs_expenses", "cashflow_last_year", "top_categories", "top_merchants", "debt_payoff",
    "portfolio_summary", "portfolio_history", "holdings", "allocation", "target_allocation", "goal_projection", "money_put_in",
    "budget_plan", "recurring_totals", "bill_calendar", "bill_audit",
    "own_and_owe", "property_valuables", "household_spending", "household_budget"]),))
minimum_for = {"Home Mortgage": "1800", "Car Loan": "385", "Jordan's Student Loan": "310", "Visa Rewards": "150", "Target RedCard": "50", "Rewards Card": "25"}
cur.execute("INSERT OR REPLACE INTO profile_ui_state (key, value) VALUES ('report_selections', ?)", (json.dumps({"debt": {
    "strategy": "avalanche", "extraPayment": "200",
    "minimums": {str(i): minimum_for[n] for i, n in cur.execute("SELECT id, name FROM accounts WHERE account_type IN ('credit', 'loan')").fetchall()}},
    "goalProjection": {"startingBalance": None, "monthlyContribution": "500", "annualReturnPct": "6", "years": 25}}),))
cur.execute("INSERT OR REPLACE INTO profile_ui_state (key, value) VALUES ('dashboard_card_settings', ?)",
            (json.dumps({"version": 2, "cards": {"daily_spending": {"detail": "full"}, "categories_by_month": {"detail": "full"}, "money_put_in": {"detail": "full"}}}),))
def inv_class(name):
    if "529" in name:
        return "education"
    return "retirement" if ("401" in name or "IRA" in name) else "taxable"
cmp_setup = {
    "formatVersion": 2,
    "householdReferencePerson": {"kind": "owner"},
    "people": [{"person": {"kind": "owner"}, "age": {"age": {"kind": "exact", "age": 42}, "confirmedOn": today.isoformat()}, "inHousehold": True}],
    "income": {"householdMethod": "total", "householdTotal": {"value": "118000", "measuredOn": today.isoformat(), "explanation": "From last year's tax return"}, "perPerson": []},
    "spending": {"period": None, "accountIds": [], "completenessConfirmed": True, "manualAnnual": None, "categoryMappings": []},
    "savingsOverrides": [],
    "investmentClasses": [{"source": {"kind": "account", "id": i}, "class": inv_class(n)} for i, n in cur.execute("SELECT id, name FROM accounts WHERE account_type = 'investment'").fetchall()],
    "debtClasses": [{"source": {"kind": "account", "id": i}, "class": ("mortgage" if "Mortgage" in n else "student_loan" if "Student" in n else "vehicle" if "Car" in n else "other")} for i, n in cur.execute("SELECT id, name FROM accounts WHERE account_type = 'loan'").fetchall()],
    "debtExclusions": [], "allocations": [],
    # Balances are only compared once the person says the accounts behind them are complete and current.
    "balanceConfirmations": [{"metric": m, "confirmedOn": today.isoformat()} for m in ("savings", "investments", "debt")], "manualOverrides": [], "cohortChoices": [], "universePreferences": [],
}
cur.execute("INSERT INTO comparison_setup (id, format_version, revision, payload, updated_at) VALUES (1, 2, 1, ?, ?)",
            (json.dumps(cmp_setup), today.isoformat() + "T00:00:00Z"))

# VS-121: the two Household cards show this month, and the month has only begun on the 1st, so each person has spending
# dated on the 1st (on(0, 1) is never in the future) in budgeted categories: the cards are never empty.
ptx(checking, on(0, 1), "Corner Market", -48.20, "Groceries", member=alex)
ptx(checking, on(0, 1), "Neighbourhood Bistro", -36.50, "Dining Out", member=jordan)
ptx(checking, on(0, 1), "Fuel Stop", -41.00, "Gas", member=alex)
`;
