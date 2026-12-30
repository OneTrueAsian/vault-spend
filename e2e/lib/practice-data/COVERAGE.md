# Practice data coverage

The shared practice data (`buildPracticeData`, `npm run demo`) gives every feature something real to act on. One row per
feature, grouped by page as in Help. **Profile**: H = main household, S = Sam, F = Fresh start. **UI** means the feature
needs no seeded rows, or only works from the app itself; the reason is given.

`practiceData.test.mjs` checks every data-backed row. A new feature adds its rows to `mainHousehold.mjs` (or another
profile) and a line here, with its test.

| Page | Feature | Profile | Data that exercises it |
| --- | --- | --- | --- |
| Dashboard | Cards, net worth trend, spending this month, top merchants | H | 15 months of history; assets; investment value history |
| Dashboard | Safe to spend | H | Switch on; checking balance and upcoming bills (recurring) |
| Dashboard | To do: quiet account | H | "Old Checking" with one deposit 60 days ago |
| Dashboard | Insights: large expense, category jump, duplicate | H | Home Depot $412.30; duplicate Chipotle pair; UAT ER bill |
| Dashboard | Layout, hide amounts, sidebar, command palette | UI | Per-device view settings, nothing to seed |
| Dashboard | Reports card: Income, spending and savings rate; Savings rate; Year by year | H | Saved layout holds the cards; 15 months of income (ACME payroll) and spending rows |
| Dashboard | Reports card: Where income went; Categories by month (Full detail); Daily spending (Full detail) | H | Saved layout with the last two at Full detail (`dashboard_card_settings`); categorized and uncategorized spending in the last 12 months |
| Dashboard | Reports card: Spending by person, over a period; Net worth by person | H | Alex and Jordan own spending rows; Jordan's accounts; Shared money |
| Dashboard | Reports card: Spending by tag | H | Tagged spending rows: "bulk buy", "work", and "family night" on three rows in earlier months |
| Dashboard | Reports cards: Compare your income, spending, savings, investments, debt | H | Saved comparison setup (owner age 42, typed income, spending completeness confirmed, every investment and loan account classified, savings, investments and debt balances confirmed) with 12+ completed months; the setup itself can still be edited in Reports |
| Dashboard | Reports cards: Compare cards before Comparisons is set up | UI | The main household has a saved setup, so this case needs one by hand: open Fresh start, add a Compare card from Add widget (it says to open the full report to set this up), or clear the saved setup in Reports, Comparisons |
| Dashboard | A layout saved by an older build, carried over | S | A rearranged layout with both old combined cards and no card sizes, plus the named layout "Sam's bills" |
| Dashboard | Cash Flow card: Six months at a glance | H | Saved layout holds the card; categorized spending and income in each of the last six months |
| Dashboard | Cash Flow card: Cash forecast | H | Checking and savings balances; recurring bills and a paycheck, so the lowest balance shows |
| Dashboard | Cash Flow card: Income vs. expenses | H | Income and spending rows in the last 3 and 6 months |
| Dashboard | Cash Flow card: This year vs. last year | H | 15 months of history, so the same months a year earlier have income and spending |
| Dashboard | Cash Flow card: Top categories | H | Categorized spending this month and the month before |
| Dashboard | Cash Flow card: Top merchants | H | Spending rows this month |
| Dashboard | Cash Flow card: Debt payoff planner | H | Three card and three loan balances, each with a saved minimum payment (`report_selections`), avalanche with $200 extra. To see "Add minimum payments to see your debt-free date.", clear one debt's Minimum payment box on Cash Flow, Debt payoff, then return to the Dashboard |
| Dashboard | Investments card: Portfolio summary | H | Saved layout holds the card; holdings with cost in several accounts; live prices off, so "Prices are entered by hand." shows. For "Accounts without holdings aren't included.", add an investment account with a balance and no holdings |
| Dashboard | Investments card: Portfolio value over time | H | 24 days of portfolio value history |
| Dashboard | Investments card: Holdings | H | More than five holdings across several accounts, so only the five largest show |
| Dashboard | Investments card: Allocation | H | Holdings of three kinds or more |
| Dashboard | Investments card: Target allocation | H | Saved targets (55/20/25). For "No targets set.", clear the targets on Investments, Mix and targets |
| Dashboard | Investments card: Goal projection | H | Saved goal figures (`report_selections`): $500 a month, 6%, 25 years, starting from the portfolio's value. For "Set your figures in the Growth calculator.", open Fresh start and add the card |
| Dashboard | Investments card: Accumulation & projection | H | At Full detail (`dashboard_card_settings`); contributions and a withdrawal; 529 plans with withdraw dates, and accounts without one |
| Dashboard | Budget card: This month's budget, with its link | H | On the saved layout; a budget this month and last |
| Dashboard | Budget card: Spending against the plan | H | Saved layout holds the card; more than eight planned spending categories and an income line, so Summary has a "more" line and Full detail lists all |
| Dashboard | Recurring card: Upcoming bills (Full detail: Coming in) | H + UI | A recurring paycheck; choose Full detail in Customize to see "Coming in" |
| Dashboard | Recurring card: Bills and income totals | H | Saved layout holds the card; bills and a paycheck |
| Dashboard | Recurring card: Bill calendar | H | Saved layout holds the card; bills still due this month and the four tracked practice bills show on their days (a bill whose next date is next month is not on this month's grid) |
| Dashboard | Recurring card: Bill costs | H + UI | Saved layout holds the card; more than five bills, so only the top five show until Full detail. To see a cancelled bill left out, mark one Canceled on Recurring |
| Dashboard | Goals card: Savings goals (Full detail) | H + UI | Goals with a target date and a linked account; choose Full detail in Customize to see the monthly need, days left and the link |
| Dashboard | Accounts card: What you own and owe | H | Saved layout holds the card; cash, investments, property, cards and loans |
| Dashboard | Accounts card: Property and valuables | H + UI | Saved layout holds the card; "Our House" and the car. To see "N more" and Full detail list more, add four more on Accounts |
| Dashboard | Household cards: Spending by person, this month; Budget by person | H | Saved layout holds both; Alex and Jordan have spending dated on the 1st of this month in budgeted categories, so neither card is empty on any day of the month |
| Dashboard | Transactions card: Recent transactions (Full detail: 20 rows) | H + UI | On the saved layout; far more than 20 rows. Choose Full detail in Customize to see 20 |
| Accounts | Every account type with explained balances | H | Checking, savings, two cards, three loans, investments; balances = start + rows |
| Accounts | Reconcile against a statement balance | H | "Statement Checking": $2,896.60 covers its first four rows |
| Accounts | Check against a statement file | H | Practice Checking, Riverbend Checking, Harborview Brokerage + PDFs in `files/` |
| Accounts | Property and valuables | H | "Our House", "2022 Toyota RAV4" |
| Accounts | Exclude a debt from the payoff planner | UI | Three loans exist; the switch is per account in the app |
| Transactions | Receipts: paperclip, Has receipts filter, view, Save a copy, remove (VS-47) | H | A made-up PNG on the Home Depot charge and a made-up one-page PDF on the Costco split |
| Transactions | Match a bank row with one you added (VS-176) | H | "Coffee with Sam" is waiting for the bank; import `13-match-what-you-added.csv` into Joint Checking |
| Transactions | Fix a category, apply to similar | H | Ferrywood Coffee, Corner Cart and Lunch Truck trios (uncategorized) |
| Transactions | Uncategorized rows | H | SQ *MYSTERY VENDOR, PAYPAL *INST XFER |
| Transactions | Split, tag, note | H | A split Costco purchase; tagged and noted rows |
| Transactions | Exclude from budget | H | Switch on; ER bill, client dinner, employer reimbursement, last month's water heater marked |
| Transactions | Bulk changes, move to account | H | Any rows; the UAT rows are a ready selection |
| Transactions | Link a transfer by hand | H | Venmo to Sam / Zelle from Sam, 10 days apart |
| Transactions | Possible transfers to review | H | Unlinked Savings Goal pairs this month and last |
| Transactions | Auto-linking | H | Switch on; one auto-made link to review; an ambiguous Holiday Fund pair; a lone Car Fund transfer |
| Transactions | Review inbox | H | Low-confidence "Local Bakery Co"; "STARBUCKS #1042 SEATTLE" uncategorized |
| Transactions | Who a transaction belongs to | H | Alex and Jordan own rows |
| Transactions | Apply a payment to a debt | UI | Loan payments exist; applying one is the app's own action |
| Recurring | Bills and income, by date and cost | H | 10 monthly items plus the bills below |
| Recurring | Paid, late, missed and price-change bills | H | Hulu (price went up), Peak Climbing Gym (missed), CloudBox (due yesterday), Trash & Recycling (steady) |
| Recurring | Trial, renewal and cancel details; To cancel; Canceled | H | Netflix (trial ending in 5 days, cancel page), Iron Works Gym (To cancel, 10 days' notice, note), Meal Kit Box (Canceled, then charged again, so To do flags it) |
| Transactions | Payee suggestions in Add transaction | H | The repeated merchants in the history; type "Sh" or "Net" |
| Settings | Budget, low balance and large charge alerts | UI | Switches are per device and off until turned on; the household's budgets, bills and large charge give them something to report |
| Recurring | Found for me (suggestions) | H | Regular merchants with no recurring item (Water Utility, Shell Oil) |
| Budget | Groups, Spent and Left, warnings | H | Budgets this month and last; over-budget categories |
| Budget | Rollover | H | Household line with rollover on |
| Budget | Envelope Caps (warn at 90%) | H | Switch on; Dining Out cap on this month |
| Budget | Suggested amounts | H | Pet Care spending with no budget line |
| Budget | Month-end review | H | Last month: overspent Shopping and Dining Out, two uncategorized rows |
| Goals | Goals on track, behind, following an account | H | Emergency Fund, Japan Trip, New Laptop, Holiday Gifts, Down Payment (follows Emergency Savings) |
| Goals | Save monthly for a yearly cost | H | "Car Registration" sinking goal |
| Cash Flow | Month view, forecast, compared with last year | H | 15 months; recurring bills |
| Cash Flow | Debt payoff | H | Visa Rewards, Target RedCard, Rewards Card, Home Mortgage, Car Loan, Jordan's Student Loan; minimum payments already saved, avalanche with $200 extra (see the Dashboard Debt payoff row to clear one) |
| Investments | Holdings, mix and targets | H | Holdings in five accounts; allocation targets |
| Investments | Gains, value history | H | Portfolio and account value history |
| Investments | Accumulation and projection | H | Sample Roth IRA (missed month, withdrawal), Sam's 529 and Alex's 529 with plans; Fidelity Brokerage (no deposits) |
| Investments | Live prices | UI | Needs the owner's own API key |
| Household | By person, budget by person | H | Alex and Jordan, plus Shared rows |
| Household | Empty state | F | No people |
| Reports | Every tab, print and PDF | H | 15 months |
| Reports → Transactions and back | Categories by month row opens its transactions; Back restores range and tab | H | categorized spending in the last 12 months, plus one Uncategorized spending row |
| Reports | Comparisons with others your age | H + UI | 12+ completed months exist; a starter setup is saved (see the Dashboard rows), and the age, income and account choices can be changed in the app |
| Settings | Feature toggles | H, F | H has the opt-in features on; F has every default |
| Settings | Profiles, switching | H, S, F | Three profiles in the registry |
| Settings | Password protection | S | Plaintext with two backups, to protect live |
| Settings | Backups, restore, move data | S | Sam's backups; the rest is the app's own action |
| Settings | Rules | H | A "Shell Oil" rule; Ferrywood Coffee is left uncategorized so a rule can be made from it |
| Settings | Bill reminders, tray, autostart, mobile, updates | UI | Device features, nothing to seed |
| Import | CSV import, match your columns | H | `files/` holds a normal bank CSV and one with unfamiliar headings |
| Ask the Vault | Questions about spending, cuts, retirement | H + UI | Reads the household's data; the retirement month is entered in the app |
| First run | Welcome, empty states | F | Empty profile |
