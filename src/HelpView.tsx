import { isPhone } from "./shared/lib/isPhone";
import { Fragment, ReactNode, useEffect, useState, type SyntheticEvent } from "react";
import type { Tab } from "./shared/native/appTypes";
import thirdPartyNotices from "../docs/THIRD-PARTY-NOTICES.txt?raw";
import { LegalNoticeHelp } from "./features/help/LegalNoticeHelp";
import { ReportIssueCard } from "./features/help/ReportIssueCard";
import { SyncHelpSteps } from "./features/help/SyncHelp";

/** One filterable unit of help content. `tags` drives search — always
 * include the entry's own visible name/heading among them (so searching
 * "dashboard" still finds the Dashboard tab bullet) plus enough synonyms
 * that a search doesn't have to guess the exact wording used on the page. */
type HelpEntry = {
  tags: string[];
  node: ReactNode;
};

function matchesQuery(tags: string[], query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return tags.some((tag) => tag.toLowerCase().includes(q));
}

// "Getting started" and "Importing transactions"/"Bulk setup-data
// import/export" are each a single ordered walkthrough — splitting them
// into individually-filterable steps would let search show "step 3"
// without "step 1 and 2", which reads as broken instructions. Each of
// those stays one whole-card entry instead; only the list-style sections
// below (independent, any-order items) filter at the individual-item level.

const GETTING_STARTED: HelpEntry = {
  tags: ["getting started", "onboarding", "first steps", "new user", "add account", "set up budget"],
  node: (
    <ol>
      <li>
        <strong>Add an account</strong> — from the Accounts tab
        ("+ Add account"), or you'll be prompted automatically the first
        time you import a file. Checking, savings, credit card, loan,
        investment, and "other" are all supported.
      </li>
      <li>
        <strong>Get your transactions in</strong>, either by importing a
        CSV from your bank (see below) or entering them by hand in
        Transactions.
      </li>
      <li>
        <strong>Set up your budget</strong> in the Budget tab — add a
        monthly amount per category, grouped as Income / Fixed / Flexible /
        Non-Monthly.
      </li>
      <li>
        From there, the Dashboard and Cash Flow tabs summarize everything
        automatically — there's nothing else to configure.
      </li>
    </ol>
  ),
};

/** One page's help: a one-sentence summary, short "How do I…" answers of 2-5 numbered steps, and
 * the other facts about the page as a short list. `tags` drive search, along with the title and
 * the questions; they keep every word the old tour entries were found by. Order follows the
 * sidebar. Each page's ? button (HelpLink) opens its section here. */
type TabHelp = {
  tab: Tab;
  title: string;
  summary: string;
  howTo: { question: string; steps: ReactNode[] }[];
  more?: ReactNode[];
  tags: string[];
};

export const TAB_HELP: TabHelp[] = [
  {
    tab: "dashboard",
    title: "Dashboard",
    summary: "Your money at a glance: net worth, cash, debt and investments first, then what needs you, your spending and recent transactions.",
    howTo: [
      {
        question: "How do I add a transaction, an account, a budget or a goal from here?",
        steps: [
          <>Use the buttons beside the page title: <strong>+ Add transaction</strong>, <strong>+ Add account</strong>, <strong>Set budget</strong> or <strong>Update goals</strong>.</>,
          <>Each opens the same form or page as on its own tab.</>,
        ],
      },
      {
        question: "How do I see what changed in my net worth?",
        steps: [
          <>Click <strong>Net worth</strong>, <strong>Cash</strong>, <strong>Debt</strong> or <strong>Investments</strong>.</>,
          <>A breakdown shows <strong>what changed</strong> and which accounts drove it.</>,
        ],
      },
      {
        question: "How do I change which cards the Dashboard shows?",
        steps: [
          <>Open the <strong>Layout</strong> menu (it reads "Layout: Default") and choose <strong>Customize</strong> from it.</>,
          <>Pin or unpin cards, or use <strong>+ Add widget</strong> to pin one specific account, goal or investment account, or to watch spending on a category, tag, store or saved filter.</>,
          <>To reorder cards, drag one by its <strong>⠿</strong> grip (it reads "Reorder" followed by the card name), or use the up and down arrows on the card. In a narrow window, Customize shows a simple list with <strong>Up</strong>, <strong>Down</strong>, <strong>To top</strong> and <strong>Move before…</strong> instead.</>,
          <>With a keyboard, focus the grip, press Space to pick up the card, use the arrow keys to move it and press Space to drop it. Esc to cancel puts it back. Tab also drops it where it is.</>,
          <>Choose <strong>Done customizing</strong> from the same menu when you're finished.</>,
        ],
      },
      {
        question: "How do I change how wide a card is?",
        steps: [
          <>Open the <strong>Layout</strong> menu and choose <strong>Customize</strong>.</>,
          <>Use the card's <strong>Size</strong> menu. It lists the sizes that suit that card: small cards go from narrow up to <strong>Half width</strong>, and larger ones up to <strong>Full width</strong>. Safe to spend has no Size menu while it sits beside Ask the Vault.</>,
          <>In a narrow window cards widen to fit, and your size comes back when there is room.</>,
        ],
      },
      {
        question: "How do I put a report on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Reports</strong>.</>,
          <>Cards there: <strong>Income, spending and savings rate</strong>, <strong>Where income went</strong>, <strong>Categories by month</strong>, <strong>Daily spending</strong>, <strong>Spending by person, over a period</strong>, <strong>Spending by tag</strong>, <strong>Savings rate</strong>, <strong>Year by year</strong> and <strong>Net worth by person</strong>. Each shows the same figures as its Reports page, over the date range you chose on Reports (Net worth by person has no range).</>,
          <>Five more compare you with people your age: <strong>Compare your income</strong>, <strong>Compare your spending</strong>, <strong>Compare your savings</strong>, <strong>Compare your investments</strong> and <strong>Compare your debt</strong>. They need your details filled in once under Reports, Comparisons; until then they say so and point you there.</>,
          <>Where a card can show more, its <strong>Summary</strong> or <strong>Full detail</strong> menu appears in Customize. Summary is the short version. <strong>Full detail</strong> shows everything the Reports page shows for it.</>,
          <>Click <strong>Open full report</strong> on a card to open that report on the same date range. A <strong>Back to Dashboard</strong> bar at the top takes you straight back.</>,
        ],
      },
      {
        question: "How do I put Cash Flow on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Cash Flow</strong>. <strong>Top merchants</strong> and <strong>Debt payoff planner</strong> also have a <strong>Pin to Dashboard</strong> button on the Cash Flow page. <strong>Open full report</strong> on a card opens the matching Cash Flow tab, and a <strong>Back to Dashboard</strong> bar there takes you back.</>,
          <><strong>Six months at a glance</strong> shows each of the last six months' spending by category, with a tick for what came in. <strong>Cash forecast</strong> draws where your checking and savings balance is heading, for the length you picked on Cash Flow's <strong>Forecast</strong> tab, with a note on how it is worked out and, when you have Recurring items, the lowest balance and its date.</>,
          <><strong>Income vs. expenses</strong> shows money in and out by month, the totals, what is left over and your savings rate. <strong>This year vs. last year</strong> sets each month's money in minus money out beside the same month a year earlier, as bars and as figures. Both cover the 3 or 6 months you picked on Cash Flow.</>,
          <><strong>Top categories</strong> shows where a month's spending went and how each category changed from the month before. <strong>Top merchants</strong> lists up to 8 places you spent the most. Both follow the month picked on Cash Flow's <strong>Look at one month</strong> tab.</>,
          <><strong>Debt payoff planner</strong> lists what you owe on each debt in your payoff plan. Once every one of them has a minimum payment typed on Cash Flow's <strong>Debt payoff</strong> tab, it also shows <strong>Debt-free in</strong> so many months, with the month and year, and the total interest, using the strategy and extra payment chosen there. A debt that would never be paid off that way reads <strong>Never at this payment level</strong>. In Customize, <strong>Full detail</strong> adds each debt's payoff date and interest.</>,
        ],
      },
      {
        question: "How do I put Investments on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Investments</strong>. <strong>Allocation</strong> also has a <strong>Pin to Dashboard</strong> button on Investments' <strong>Mix and targets</strong> tab. <strong>Open full report</strong> on a card opens the matching Investments tab, and a <strong>Back to Dashboard</strong> bar there takes you back.</>,
          <><strong>Portfolio summary</strong> shows your portfolio's value, what you paid, your total gain or loss and today's. <strong>Portfolio value over time</strong> draws that value over time, with the dates it covers. <strong>Holdings</strong> lists your five largest holdings by value, each with its account, value and gain or loss. <strong>Portfolio summary</strong> and <strong>Holdings</strong> also say how fresh the prices are: how many holdings are "priced today" (for example "3 of 4 priced today"), then <strong>Live prices last tried</strong> with the date and time (<strong>Live prices haven't been tried yet.</strong> before the first try), or <strong>Prices are entered by hand.</strong> when live prices are off. An investment account with a balance but no holdings is left out of these figures, and Portfolio summary then says <strong>Accounts without holdings aren't included.</strong></>,
          <><strong>Allocation</strong> shows what your holdings are in, by kind. <strong>Target allocation</strong> compares each kind's share now against the target you chose and how far off it is; before you set targets it shows the shares and <strong>No targets set.</strong></>,
          <><strong>Goal projection</strong> shows where the figures saved on the <strong>Growth calculator</strong> tab would lead, and lists them underneath. With nothing to project it says <strong>Set your figures in the Growth calculator.</strong> <strong>Accumulation &amp; projection</strong> totals what you have put into your investment accounts, what they are worth now and where their saved plans lead. It follows the today's dollars choice on Investments' <strong>Money put in</strong> tab. In Customize, <strong>Full detail</strong> shows the figures account by account.</>,
          <>A single investment account you have pinned is its own card. Its <strong>View in Investments</strong> link opens the <strong>Holdings</strong> tab at that account, with the <strong>Back to Dashboard</strong> bar.</>,
        ],
      },
      {
        question: "How do I put Budget, Recurring and Goals on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Budget</strong>, <strong>Recurring</strong> or <strong>Goals</strong>. Their pages also have <strong>Pin to Dashboard</strong> buttons: on Budget for <strong>This month's budget</strong> and <strong>Spending against the plan</strong>; on Recurring for <strong>Bills and income totals</strong>, and in the List, Calendar and Audit views for <strong>Upcoming bills</strong>, <strong>Bill calendar</strong> and <strong>Bill costs</strong>; and on Goals for <strong>Savings goals</strong>.</>,
          <><strong>Spending against the plan</strong> shows this month's spending by category against what you planned. <strong>Bills and income totals</strong> shows both a month and a year. <strong>Bill calendar</strong> shows this month's bills and income on their days; in a narrow card it scrolls sideways. <strong>Bill costs</strong> lists what your five biggest bills cost a month, leaving out canceled ones. The Budget and Recurring cards always show this month.</>,
          <>In Customize, <strong>Full detail</strong> shows every category and the income line on <strong>Spending against the plan</strong>, every bill on <strong>Bill costs</strong>, and the next income under <strong>Coming in</strong> on <strong>Upcoming bills</strong>. On <strong>Savings goals</strong> it adds what each goal needs a month, its days left and the account or person it is linked to.</>,
          <><strong>Open full report</strong> on a card opens its page (on Recurring, the matching view), and a <strong>Back to Dashboard</strong> bar there takes you back.</>,
        ],
      },
      {
        question: "How do I put Accounts and Transactions on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Accounts</strong> or <strong>Transactions</strong>. Their pages also have <strong>Pin to Dashboard</strong> buttons. On Accounts, <strong>What you own and owe</strong> and <strong>Property and valuables</strong> have theirs at the foot of each of those sections. On Transactions, the button for <strong>Recent transactions</strong> is at the foot of the <strong>More</strong> menu beside the page's buttons.</>,
          <><strong>What you own and owe</strong> shows the same two bars and net worth as the Accounts page. <strong>Property and valuables</strong> shows their total and the five most valuable.</>,
          <>In Customize, <strong>Full detail</strong> lists every property and valuable on <strong>Property and valuables</strong>, and shows 20 rows instead of 8 on <strong>Recent transactions</strong>.</>,
          <><strong>Open full report</strong> on a card opens its page, and a <strong>Back to Dashboard</strong> bar there takes you back.</>,
        ],
      },
      {
        question: "How do I put the Household report on the Dashboard?",
        steps: [
          <>Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then click <strong>+ Add widget</strong> and look under <strong>Household</strong>. The Household page also has <strong>Pin to Dashboard</strong> buttons: <strong>Spending by person, this month</strong> has one at the foot of its section, and <strong>Budget by person</strong> has one at the foot of its section once the budget has loaded.</>,
          <><strong>Spending by person, this month</strong> shows each person's spending by category, the biggest one-off cost for each, and a table of what each person earned and spent. <strong>Budget by person</strong> shows each person's share of what has been spent against the shared budget. It scrolls sideways when there are many people or the card is narrow.</>,
          <>Both cards always show this month, even if the Household page is on another month. <strong>Open full report</strong> opens the Household page on this month, and a <strong>Back to Dashboard</strong> bar there takes you back.</>,
        ],
      },
      {
        question: "How do I keep an eye on spending like coffee or takeout?",
        steps: [
          <>Open <strong>+ Add widget</strong> and, under <strong>Pin a specific item</strong>, pick a <strong>Category</strong>, <strong>Tag</strong> or <strong>Saved filter</strong>, or type a <strong>Store</strong> name as it appears in your transactions.</>,
          <>The tile shows what you've spent on it this month so far, and your <strong>usual month</strong>: the average of the last 3 full months you have transactions for.</>,
          <>Click <strong>See this month's transactions</strong> to open those transactions. A saved filter's own dates are not used: the tile is always about this month.</>,
        ],
      },
      {
        question: "How do I save my own layout?",
        steps: [
          <>After customizing, the Layout menu shows "Custom (unsaved)".</>,
          <>Click <strong>+ Save as</strong> and give it a name. If a saved layout already has that name, the button changes to <strong>Replace</strong>.</>,
          <>Pick it from the Layout menu any time, next to the built-in Default, Bills Focus and Investor Focus, or select it and click <strong>Delete</strong> to remove it. You'll be asked to confirm first.</>,
        ],
      },
      {
        question: "How do I hide my amounts when someone is looking?",
        steps: [
          <>Click <strong>Hide amounts</strong> at the bottom of the sidebar.</>,
          <>Every dollar figure shows as ••••. Click <strong>Show amounts</strong> to bring them back.</>,
        ],
      },
      {
        question: "How do I see the tab names when the sidebar shows only icons?",
        steps: [
          <>In a window under 1000 pixels wide the sidebar shows icons only. Point at an icon, or move to it with Tab, to see its name.</>,
          <>Click <strong>☰ Show names</strong> at the top of the sidebar to open the full sidebar over the page.</>,
          <>Choosing a tab, pressing Escape or clicking elsewhere closes it again.</>,
        ],
      },
      {
        question: "How do I jump anywhere quickly?",
        steps: [
          <>Press <strong>Ctrl+K</strong> to open the command palette.</>,
          <>Type the name of a tab, account, goal or transaction and press Enter. Press <strong>?</strong> outside a text box for the list of shortcuts.</>,
        ],
      },
    ],
    more: [
      <>The <strong>To do</strong> card, right under the four money cards, lists what needs you: uncategorized transactions, bills due in the next 3 days, everyday accounts with no activity for 30+ days, Recurring bills that look missed or changed price, and a finished month waiting for its <strong>month-end review</strong>. Each row jumps to where it's fixed.</>,
      <><strong>Safe to spend</strong> shows what's left of your cash after the Recurring bills due before your next paycheck, with an optional buffer you choose to keep (see FAQ).</>,
      <>The ring shows how many months of expenses your cash and savings cover, at your average spending over the last 90 days, against a goal of 6 months.</>,
      <>The spending-so-far card, named after this month (for example <strong>Spending in March 2026 so far</strong>), shows this month's spending by category, with how it compares to the same days last month. Click <strong>Everything else</strong> to open the smaller categories, and <strong>Show fewer</strong> to close them again. Under the bars, <strong>Biggest one-off cost</strong> names the largest single purchase.</>,
      <>The <strong>Savings goals</strong> card shows every goal's progress toward its target. An <strong>Insights</strong> feed surfaces things worth a look on its own: a category on pace to go over budget, a month-over-month jump, an unusually large charge, and good news too, like a category you meaningfully cut back on.</>,
      <>The links on cards open the matching tab. On the Reports, Cash Flow, Investments, Budget, Recurring, Goals, Accounts, Transactions and Household cards the link reads <strong>Open full report</strong>: for example, <strong>Allocation</strong> opens Investments' <strong>Mix and targets</strong>, <strong>Top merchants</strong> opens Cash Flow's <strong>Look at one month</strong>, <strong>Debt payoff planner</strong> opens Cash Flow's <strong>Debt payoff</strong> and <strong>Net worth by person</strong> opens Reports' <strong>Tags and people</strong>.</>,
      <>The <strong>Ask the Vault</strong> question box sits at the top of the page, under the title (beside <strong>Safe to spend</strong> when that is turned on and first; see FAQ), and people who are new here also see a <strong>Get started</strong> checklist.</>,
    ],
    tags: [
      "dashboard", "net worth", "insights", "budget alerts", "spending", "what changed", "customize", "pin widget", "add widget",
      "pin account", "pin goal", "pin investment", "layout", "save layout", "custom layout", "named layout", "bills focus",
      "investor focus", "quick actions", "get started", "checklist", "ask the vault", "safe to spend", "payday", "to do",
      "needs a look", "month-end review", "hide amounts", "privacy", "command palette", "keyboard shortcuts", "ctrl+k",
      "runway", "sidebar", "show names", "icons", "narrow window", "reorder cards", "drag cards", "move cards",
    ],
  },
  {
    tab: "accounts",
    title: "Accounts",
    summary: "Every account grouped by type, with running totals for what you own, what you owe and your net worth.",
    howTo: [
      {
        question: "How do I add or change an account?",
        steps: [
          <>Click <strong>+ Add account</strong> beside the page title. Checking, savings, credit card, loan, investment and other are all supported.</>,
          <>To change one, open the <strong>⋯</strong> menu on its row and choose <strong>Edit</strong>: its type, institution, last-4 digits and which family member it belongs to. <strong>Delete</strong> in the same menu removes it, after asking.</>,
          <>Not using an account any more? Choose <strong>Hide</strong> in the same menu. It moves to <strong>Hidden accounts</strong> at the bottom of the page and out of the lists where you pick an account. Its history stays, and its balance still counts in your totals. Choose <strong>Unhide</strong> to bring it back.</>,
        ],
      },
      {
        question: "How do I correct a balance?",
        steps: [
          <>Click the account's balance (or, on a credit card, its limit).</>,
          <>Type the right amount and press Enter. Escape leaves it as it was.</>,
        ],
      },
      {
        question: "How do I open an account's own page?",
        steps: [
          <>Click anywhere on the account's row, or choose <strong>Details</strong> in its <strong>⋯</strong> menu.</>,
          <>Its page shows a <strong>Balance over the last year</strong> chart and its transactions. For a credit card the chart is titled <strong>Available credit over the last year</strong> and for a loan <strong>Amount owed over the last year</strong>, and the amount owed on a card shows at the top of its page.</>,
        ],
      },
      {
        question: "How do I reconcile an account against a statement?",
        steps: [
          <>Open the <strong>⋯</strong> menu on an account's row and choose <strong>Reconcile with a statement</strong>.</>,
          <>Enter the statement's ending balance and tick each transaction that appears on it.</>,
          <>Finish once the difference reaches $0.00 (see FAQ).</>,
        ],
      },
      {
        question: "How do I check an account against my statement file?",
        steps: [
          <>Open the account's page and enter the statement's start and end dates under <strong>Reconcile with a statement</strong>.</>,
          <>Choose <strong>Upload a statement</strong> and pick the PDF. The app checks each line against your transactions, and anything missing can be added with one click.</>,
          <>If the app hasn't seen your bank's statements before, it may ask you to click a few examples. It remembers them for next time. A picture-only PDF can't be read, so use your bank's CSV or OFX download instead (<strong>Use a CSV or OFX download</strong>).</>,
        ],
      },
      {
        question: "How do I see what changed in my net worth?",
        steps: [
          <>Click <strong>What you own</strong>, <strong>What you owe</strong> or <strong>Net worth</strong>.</>,
          <>A breakdown shows <strong>what changed</strong> and which accounts drove it.</>,
        ],
      },
      {
        question: "How do I add a home or a vehicle?",
        steps: [
          <>Scroll to <strong>Property and valuables</strong>, the last group on this tab, and click <strong>Add property or valuable</strong>.</>,
          <>Add it with its value. It counts in your net worth. Click its value to update it; its <strong>⋯</strong> menu says who it belongs to or deletes it.</>,
        ],
      },
    ],
    more: [
      <>At the top, <strong>What you own and owe</strong> shows two bars: what you own, split into cash, investments and other accounts, and property and valuables, and what you owe, split into credit cards and loans. The key under the bars names each kind with its amount. Hidden accounts count in these bars, as they do in the three totals.</>,
      <>Accounts are grouped as <strong>Cash</strong>, <strong>Borrowing</strong> (credit cards and loans), <strong>Investments and other</strong> and <strong>Property and valuables</strong>, each group in one box with its total; the biggest balance comes first.</>,
    ],
    tags: [
      "accounts", "net worth", "assets", "liabilities", "what changed", "account type", "credit", "loan", "investment",
      "institution", "details", "reconcile", "reconciliation", "statement", "cleared", "balance history", "property",
      "valuables", "edit account", "credit limit", "correct balance",
    ],
  },
  {
    tab: "ledger",
    title: "Transactions",
    summary: "Every transaction, with filters, categories, tags, splits, notes, family members and transfers between your own accounts.",
    howTo: [
      {
        question: "How do I add a transaction by hand?",
        steps: [
          <>Click <strong>Add transaction</strong> beside the page title. It starts on the account you added to last, and you can change it there.</>,
          <>Fill in the date, the description and the amount, without a minus sign. As you type the description, payees you have used before are offered; picking one also fills in the category you usually give it, unless you have already chosen one.</>,
          <>Choose <strong>Money out</strong> or <strong>Money in</strong>. On a credit card or loan the choice reads <strong>Charge</strong> or <strong>Payment</strong>.</>,
          <>Leave Category on Auto-categorize, or pick one, and click <strong>Add transaction</strong>. On a computer you can first click <strong>Add receipt</strong> to attach a JPG, PNG or PDF to it.</>,
        ],
      },
      {
        question: "How do I fix a transaction's category?",
        steps: [
          <>Click the category on its row. A red <strong>Needs a category</strong> means it has none yet.</>,
          <>Pick the right one.</>,
          <>To see only the ones without a category, click <strong>Review</strong> on the line above the table that counts them.</>,
        ],
      },
      {
        question: "How do I split, tag, note or delete a transaction?",
        steps: [
          <>Open the <strong>⋯</strong> menu at the end of its row.</>,
          <>Choose <strong>Split</strong> (or Edit splits), <strong>Add tag</strong>, <strong>Add note</strong> (or Edit note), <strong>Apply to a debt</strong> or <strong>Delete</strong> from the list.</>,
          <>A split divides it into as many category and amount lines as you need, each with an optional note.</>,
        ],
      },
      {
        question: "How do I attach a receipt to a transaction?",
        steps: [
          <>Open the <strong>⋯</strong> menu on the row and choose <strong>Receipts</strong>. On a transfer row, choose <strong>Receipts for</strong> the account on the side you mean.</>,
          <>Click <strong>Add receipt</strong> and pick a JPG, PNG or PDF file. A PDF can be up to 10 MB and a photo up to 40 MB; large photos are made smaller. A profile can hold 250 MB of receipts.</>,
          <>Use <strong>View</strong>, <strong>Save a copy</strong> or <strong>Remove</strong>. A copy you save yourself is not password protected.</>,
          <>Rows with a receipt show a paperclip. To list only those, open <strong>More filters</strong> and tick <strong>Has receipts</strong>.</>,
          <>Receipts are kept inside your profile, so backups and full copies (<strong>Export a copy</strong>) include them; CSV exports don&apos;t, and they aren&apos;t sent to phones. A removed receipt is still in older backups until they are replaced (only the 5 most recent are kept), and in the old data file a restore or a move leaves behind. A deleted transaction&apos;s receipts are removed when you open the profile a day or more after deleting it; older backups still have them.</>,
        ],
      },
      {
        question: "How do I avoid counting a purchase I added by hand twice?",
        steps: [
          <>Import the file as usual. A row with the same account and amount, dated within 7 days of your transaction, is marked <strong>Looks like one you added</strong>.</>,
          <>Choose <strong>Same purchase</strong> to keep one transaction. It takes the bank&apos;s date and description, and keeps your category, note, tags, splits and receipts.</>,
          <>Choose <strong>Keep both</strong> if they are two different purchases. <strong>Import</strong> stays off until every ticked suggestion has an answer.</>,
          <>Only transactions added by hand, or imported while still pending, from this version on are suggested. Imports done on a phone don&apos;t suggest matches.</>,
        ],
      },
      {
        question: "How do I keep a transaction out of my budget?",
        steps: [
          <>Turn on <strong>Exclude from budget</strong> in Settings → Features → Feature toggles. It is off until you do.</>,
          <>On the Transactions page, open the <strong>⋯</strong> menu on the row and choose <strong>Exclude from budget</strong>. To mark several at once, tick the rows and use the same button in the bar above the table.</>,
          <>The row gets a <strong>Not in budget</strong> tag. The Budget page no longer counts it as spent, which suits a work expense you'll be paid back for or a one-off medical bill. It still shows in Reports, Cash Flow and your account balances.</>,
          <>To count it again, choose <strong>Include in budget</strong> from the same menu or bar. Transfers between your own accounts are already left out of your budget, so they can't be marked.</>,
        ],
      },
      {
        question: "How do I change many transactions at once?",
        steps: [
          <>Tick the rows, or the box at the top of the table for every matching row.</>,
          <>Use the bar above the table to set the category or tags for all of them at once (see FAQ for the limit of 250).</>,
        ],
      },
      {
        question: "How do I move transactions to another account?",
        steps: [
          <>Tick the rows that were filed under the wrong account, then choose <strong>Move to account</strong> in the bar above the table and pick where they belong. You can also change the account on a single row from its Account column.</>,
          <>A window shows what will move and what each account's balance becomes. Nothing changes until you choose <strong>Move</strong>. Amounts, dates, categories, tags, notes, splits, receipts and who each transaction is for stay exactly as they were.</>,
          <>Older transactions can move too. When the saved balances for those months recorded what they counted, Vault Spend corrects them for you and the window says how many. When an older saved balance can't tell which transactions it counted (balances saved by earlier versions, or ones you typed yourself), the window asks you for the correct balance of each account after the move. Enter it, or choose <strong>Keep this balance</strong> if the one shown is already right, then choose <strong>Review the move</strong>. Your transactions move, and the balances you confirm apply from today. This doesn't rebuild old months: older saved balances keep their values, so a past month's chart can still show a gap where the move was made.</>,
          <>It is all or nothing. Vault Spend says why nothing will move if any selected transaction was already counted when you reconcile an account, is part of a linked transfer or an applied debt payment, has a loan principal amount that doesn't fit the new account, would look like a duplicate of a transaction already in the new account, or sits in an account that has a saved balance dated in the future. Fix that first, for example by unlinking the transfer, then try again. If the saved balances look damaged, the window says so and nothing moves; confirming a balance can't fix that.</>,
          <>A move can't be undone with one click. To put transactions back, move them again, as long as they still qualify. A transaction you had ticked for reconciling is unticked, so tick it again. To look back at moves you have already made, open the <strong>⋯</strong> menu at the top of the Transactions tab and choose <strong>Account move history</strong>. It shows the latest moves with each account's balance before and after.</>,
        ],
      },
      {
        question: "How do I link a transfer between my own accounts?",
        steps: [
          <>Use the "N possible transfers — review" suggestion, or tick two rows and choose <strong>Link as transfer</strong>.</>,
          <>A linked pair shows as one row and never counts as income or spending.</>,
          <>Don't want a pair suggested again? Choose <strong>Dismiss</strong> on it (or Dismiss selected / Dismiss all). It stops that pair being suggested for good without changing either transaction, and Link still works on it any time.</>,
        ],
      },
      {
        question: "How do I review new or unusual transactions?",
        steps: [
          <>After an import, or any time from <strong>Review transactions</strong>, a dialog lists transactions worth a second look: uncategorized, a low-confidence guess, a possible duplicate, or an unusually large charge.</>,
          <>Accept, change or skip the suggested category for each.</>,
        ],
      },
      {
        question: "How do I record who a transaction belongs to?",
        steps: [
          <>Open the <strong>⋯</strong> More actions menu beside the page title and choose <strong>Manage family members</strong> to add people.</>,
          <>Pick the person on any account, transaction, goal, asset or recurring item. The <strong>Member</strong> column appears as soon as you add a person. To set many at once, tick the transactions and choose <strong>Set member to</strong> in the bar that appears.</>,
        ],
      },
    ],
    more: [
      <>Filter by account, category, tag or family member. The table shows rows a few at a time; use <strong>Show 50 more</strong> under it.</>,
      <>Prefer not to review transfers one by one? Turn on <strong>Link matching transfers automatically</strong> in Settings → Features; the pairs it links are listed under "N auto-linked — review". A linked transfer's ⋯ menu has <strong>Unlink transfer…</strong> and one note action per leg, since each side is still its own transaction.</>,
      <>On a loan account, <strong>Split principal</strong> takes the place of Apply to a debt, and a payment applied to a debt shows under its description, with Undo.</>,
      <>Rows are <strong>compact</strong> by default; switch to Comfortable with the toggle above the table.</>,
      <>The line under the title counts your transactions and how many were sorted automatically or by you.</>,
    ],
    tags: [
      "ledger", "transactions", "filter", "split", "tag", "bulk tag", "debt payment", "family member", "manage family members", "member column", "set member",
      "density", "compact", "comfortable", "transfer", "link", "unlink", "possible transfers", "dismiss", "auto-link",
      "auto-linked", "review inbox", "inbox", "note", "notes", "annotate", "add transaction", "money out", "money in",
      "charge", "payment", "needs a category", "uncategorized", "apply to a debt", "split principal", "delete transaction",
      "row menu", "exclude from budget", "not in budget", "include in budget", "account move", "account move history", "move history", "move transactions", "move to account",
    ],
  },
  {
    tab: "recurring",
    title: "Recurring",
    summary: "Your regular bills and income, when each is next due, and whether it was paid.",
    howTo: [
      {
        question: "How do I add a recurring bill or income?",
        steps: [
          <>Click <strong>Add recurring</strong> under the list.</>,
          <>Name it the way it appears on your statement, then give its amount, how often it comes (Weekly, Every 2 weeks, Monthly or Yearly) and its next date.</>,
        ],
      },
      {
        question: "How do I add one Vault Spend found for me?",
        steps: [
          <>The <strong>Suggested</strong> section above the list shows merchant and amount pairs in your transactions that look recurring but aren't on your list yet.</>,
          <>Click <strong>Add</strong> to put one on your list without typing it in, or <strong>Dismiss</strong> to hide it.</>,
        ],
      },
      {
        question: "How do I change or stop a recurring item?",
        steps: [
          <>Click <strong>Edit</strong> on its row to change it in place.</>,
          <>Mark it <strong>Keep</strong>, <strong>Reviewing</strong>, <strong>To cancel</strong> or <strong>Canceled</strong>.</>,
          <><strong>To cancel</strong> is for something you still have to cancel: it is still counted and expected. Once it is really canceled, mark it <strong>Canceled</strong> and it leaves your totals, forecast, calendar and reminders. If a charge still arrives after that day, the Dashboard tells you.</>,
        ],
      },
      {
        question: "How do I keep track of a free trial or a renewal?",
        steps: [
          <>Click <strong>Trial &amp; renewal</strong> on the item's row.</>,
          <>Fill in whatever you know: when the free trial ends, how many days' notice canceling needs, how many days before you want a reminder, the cancel or help page, and a note. All of it is optional.</>,
          <>The row then says when to decide, and <strong>Open cancel page</strong> takes you to the address you saved. The Dashboard lists it in the week before. Vault Spend never cancels anything for you.</>,
        ],
      },
      {
        question: "How do I see my bills by date or by cost?",
        steps: [
          <>Switch from <strong>List</strong> to <strong>Calendar</strong> to see what's due on each day of a month.</>,
          <>Choose <strong>Audit</strong> to see what each item costs a month, to decide what to keep.</>,
        ],
      },
    ],
    more: [
      <>The two totals at the top, <strong>Bills</strong> and <strong>Income</strong>, show a month in large text and a year underneath; income is an estimate.</>,
      <>Each bill is checked against your transactions: it shows when a matching charge has posted, flags a bill that looks <strong>missed</strong>, and calls out a <strong>price change</strong> when a charge comes in different after a steady run (see FAQ). A bill due within 3 days says <strong>Due soon</strong>.</>,
    ],
    tags: [
      "recurring", "bills", "subscriptions", "suggested", "matched", "paid", "missed", "price change", "price increase",
      "add recurring", "yearly", "every 2 weeks", "weekly", "monthly", "calendar", "audit", "keep", "canceled", "due soon",
      "to cancel", "free trial", "trial", "renewal", "cancel page", "decide by",
    ],
  },
  {
    tab: "budget",
    title: "Budget",
    summary: "This month's plan per category: what you budgeted, what you've spent and what's left, with other months a click away.",
    howTo: [
      {
        question: "How do I set a category's budget?",
        steps: [
          <>Type the amount into the category's <strong>Budget</strong> field.</>,
          <>Press Enter or Tab to save. Escape puts back the old amount. With Hide amounts on, click the hidden amount to change it.</>,
        ],
      },
      {
        question: "How do I change a category's settings?",
        steps: [
          <>Open the <strong>⋯</strong> menu at the end of its row.</>,
          <>Tick <strong>Roll over unspent</strong> (see FAQ) or <strong>Warn at 90%</strong>, choose <strong>Move to</strong> another group, <strong>Move up</strong> or <strong>Move down</strong>, or <strong>Delete</strong> to remove it.</>,
          <>The row then says "Rolls over" or "Warns at 90%" so you can see it at a glance. You can also drag a row by its ⠿ handle.</>,
        ],
      },
      {
        question: "How do I see the transactions behind a number?",
        steps: [
          <>Click the category's name.</>,
          <>Every transaction behind it is listed; fix any that are miscategorized right there.</>,
        ],
      },
      {
        question: "How do I get suggested amounts?",
        steps: [
          <>Click <strong>Suggest from 3-month average</strong>.</>,
          <>Accept the proposed amount for each category, line by line.</>,
        ],
      },
      {
        question: "How do I look back at a finished month?",
        steps: [
          <>Move to it with the month arrows.</>,
          <>Choose <strong>Month-end review</strong> for a short walk through how it went: what ran over, what's still uncategorized, and how your goals moved.</>,
        ],
      },
    ],
    more: [
      <>The <strong>Spending against the plan</strong> card at the top shows each category's spending as a bar, with an outline for what you planned. The part of a bar that goes past its outline is spending over plan. The card shows your eight biggest categories and says how many more there are. Under the bars, a line says how much income has come in so far, and another says how much of your planned income "isn't given a job yet", meaning no expense line has claimed it.</>,
      <>Categories are grouped as Income, Fixed, Flexible and Non-Monthly, each in its own card. Income shows <strong>Planned</strong>, <strong>Received</strong> and <strong>Still expected</strong>. The others show <strong>Planned</strong>, <strong>Spent</strong> and <strong>Left</strong>, with a note such as <strong>All used</strong>, <strong>Close to limit</strong> or <strong>Over</strong>. A card's heading shows its total progress, such as "$2,300.00 of $3,607.00 · 64% used".</>,
      <>A line shows how much of your budgeted income no expense line has claimed yet. On the current month each expense bar carries a tick for how far through the month you are; a bar filled past the tick is running ahead of an even pace.</>,
      <>Red means over budget. A category spent exactly to its budget says "Used in full".</>,
    ],
    tags: [
      "budget", "budgeted", "actual", "drag", "reorder", "category", "unallocated", "pace", "warn at 90%", "suggest",
      "3-month average", "rollover", "roll over unspent", "month-end review", "planned spending", "spent so far",
      "left to spend", "used in full", "rolls over", "move to", "group",
    ],
  },
  {
    tab: "buckets",
    title: "Goals",
    summary: "Savings goals with a target amount and date, showing how much you've put aside and whether you're on track.",
    howTo: [
      {
        question: "How do I create a goal?",
        steps: [
          <>On an empty Goals page click <strong>Create a goal</strong>, or one of the examples (Emergency fund, Holiday, New car) to start with that name. Once you have goals, use the <strong>+ New goal</strong> tile.</>,
          <>Add an optional target amount and date, link an account or a family member, and pick an <strong>icon</strong> and <strong>color</strong>.</>,
          <>Click <strong>Create</strong>.</>,
        ],
      },
      {
        question: "How do I add money to a goal?",
        steps: [
          <>Click <strong>+ Add</strong> on the goal's card.</>,
          <>Enter the amount (a negative amount takes money out) and an optional note, then click <strong>Add</strong>.</>,
        ],
      },
      {
        question: "How do I make a goal follow an account's balance?",
        steps: [
          <>Click <strong>Edit</strong> on the goal and link it to an account.</>,
          <>Tick <strong>Progress follows this account's balance</strong>. Its progress then updates by itself.</>,
        ],
      },
      {
        question: "How do I save a little every month for a yearly cost?",
        steps: [
          <>Set <strong>Auto-contribute monthly</strong> on the goal, for something like insurance or gifts that only comes due once a year.</>,
          <>Vault Spend adds that amount once each month (see FAQ).</>,
        ],
      },
    ],
    more: [
      <>Each goal keeps a running total and its contribution history.</>,
      <>A goal with a target date shows its <strong>monthly pace</strong>, what you've actually been adding over the last three months, and whether that gets it there on time (on track or behind).</>,
    ],
    tags: [
      "goals", "savings goal", "target amount", "contribution", "icon", "color", "auto-contribute", "sinking fund",
      "family member", "pace", "on track", "behind", "projection", "track account balance", "add contribution",
      "create a goal", "new goal", "emergency fund",
    ],
  },
  {
    tab: "cashflow",
    title: "Cash Flow",
    summary: "Money in and out over recent months, a forecast of your balance, and a plan for paying off your debts, in five tabs under a six-month overview.",
    howTo: [
      {
        question: "How do I see one month's spending?",
        steps: [
          <>Open <strong>Month by month</strong> and choose a 3 or 6 month window. Click a month's bar to see its spending by category and any unusually large charges.</>,
          <>Or open <strong>Look at one month</strong> for that month's <strong>Top categories</strong> and <strong>Top merchants</strong>, with a picker to look further back.</>,
          <>Open <strong>Compared with last year</strong> to set each month against the year before.</>,
        ],
      },
      {
        question: "How do I see where my balance is heading?",
        steps: [
          <>Open the <strong>Forecast</strong> tab and pick 30, 60 or 90 days, or 6 or 12 months to see yearly bills coming.</>,
          <>Your checking and savings balance is projected with each Recurring bill and paycheck landing on its due date, the lowest balance called out, and a "Coming up" list (see FAQ).</>,
        ],
      },
      {
        question: "How do I plan paying off my debts?",
        steps: [
          <>Open the <strong>Debt payoff</strong> tab.</>,
          <>Choose snowball or avalanche to see how fast your credit cards and loans clear. Untick Include to leave one out (see FAQ).</>,
        ],
      },
    ],
    more: [
      <>The <strong>Six months at a glance</strong> card above the tabs shows each of the last six months as stacked spending by category, with a tick for what came in that month.</>,
      <>"Top categories" and "Top merchants" cover a single month (this one, with a picker to look back further) and show a month-over-month trend per category.</>,
    ],
    tags: ["cash flow", "six months at a glance", "look at one month", "month by month", "compared with last year", "income", "expenses", "forecast", "debt payoff planner", "top categories", "top merchants", "year over year", "compare to last year", "snowball", "avalanche"],
  },
  {
    tab: "investments",
    title: "Investments",
    summary: "Your holdings in each account, what they're worth and how they've done, and where they're headed, in four tabs under a bar showing what your investments are in.",
    howTo: [
      {
        question: "How do I add a holding?",
        steps: [
          <>On the <strong>Holdings</strong> tab, click <strong>Add holding</strong> and enter its shares, price and cost basis.</>,
          <>Prices are yours to keep up to date, unless you turn on live prices in Settings → Features: then a new holding fills in its price by symbol and existing ones stay current by themselves (see FAQ).</>,
        ],
      },
      {
        question: "How do I add several current holdings at once?",
        steps: [
          <>On Investments, click <strong>Import holdings</strong> and choose an investment account. Browse for a CSV in the app, drop a CSV onto the file area, or paste spreadsheet rows including their headings.</>,
          <>Match the symbol, shares, current price per share, and what you paid in total. Name and asset class are optional. Use a decimal point for numbers; unknown costs must be filled in rather than treated as zero. Excel workbooks must first be saved as CSV or copied as rows.</>,
          <>Review the rows and untick anything you do not want. Existing symbols in this account are excluded; choose at most one row for each repeated symbol. Prices come from your file, though enabled live prices may update them later.</>,
          <>Check the resulting account value, then click the button at the bottom that starts with <strong>Add</strong> and shows the count, such as <strong>Add 3 holdings</strong> (<strong>Add 1 holding</strong> for one). Once an account has holdings, their combined value supplies its balance, so include every current position if you want it to match your statement. The import adds current holdings, not past trades or tax lots.</>,
          <>Import up to 5,000 rows and 5 MB at a time. Nothing is saved until you confirm. Closing the dialog or changing or locking the profile discards the preview; idle previews expire after 15 minutes.</>,
        ],
      },
      {
        question: "How do I see what's driving my gains or losses?",
        steps: [
          <>Click <strong>Total gain/loss</strong> or <strong>Today's gain/loss</strong>.</>,
          <>See which holdings are driving it.</>,
        ],
      },
      {
        question: "How do I check my mix of investments?",
        steps: [
          <>Open the <strong>Mix and targets</strong> tab and set a <strong>Target allocation</strong> by asset class.</>,
          <>See how far each has drifted from where you want it.</>,
        ],
      },
      {
        question: "How do I project a future balance?",
        steps: [
          <>On the <strong>Growth calculator</strong> tab, in the <strong>goal projection</strong> calculator, enter a starting amount, a monthly contribution and an assumed yearly return.</>,
          <>Click <strong>Save as goal</strong> to turn the projection into a real goal.</>,
        ],
      },
      {
        question: "How do I plan an account's contributions and withdraw date?",
        steps: [
          <>Open the investment account's page (click its row on Accounts).</>,
          <>Set its plan. Its <strong>Accumulation &amp; projection</strong> card shows the cash put in, what it's worth now, and where it's headed by its withdraw date (see FAQ).</>,
        ],
      },
    ],
    more: [
      <>The bar above the tabs, <strong>What your investments are in</strong>, splits your total by kind of investment. The key under the bar names each kind with its share. <strong>Money put in</strong> shows what you have added to each investment account over time.</>,
      <>Each holding shows its computed value and gain or loss.</>,
      <>Vault Spend records your portfolio's value each day you open it or refresh prices, so the <strong>Portfolio value over time</strong> chart builds up.</>,
    ],
    tags: [
      "investments", "holdings", "shares", "cost basis", "gain loss", "what changed", "goal projection", "live prices",
      "stocks", "alpha vantage", "finnhub", "twelve data", "portfolio history", "allocation", "target allocation", "drift",
      "rebalance", "save as goal", "accumulation", "projection", "roth", "529", "contributions", "withdraw", "add holding", "import holdings", "bulk upload", "csv", "spreadsheet",
    ],
  },
  {
    tab: "household",
    title: "Household",
    summary: "Spending, income, net worth and the budget, broken down by family member.",
    howTo: [
      {
        question: "How do I start splitting things by person?",
        steps: [
          <>On Transactions, open the <strong>⋯</strong> More actions menu and choose <strong>Manage family members</strong> to add people.</>,
          <>Assign accounts, transactions and more to them. Anything not assigned to anyone shows under "Shared". You can also click <strong>Add person</strong> on this page, and use <strong>Rename</strong> or <strong>Remove</strong> on a person's row in the <strong>People</strong> card.</>,
        ],
      },
      {
        question: "How do I look at another month?",
        steps: [
          <>Use the month arrows at the top.</>,
          <>Spending and income follow the month you're viewing. Net worth by person is always as of today; it isn't a monthly figure the way the cards above it are.</>,
        ],
      },
    ],
    more: [
      <><strong>Spending by person</strong> stacks each person's spending by category, with a tick for what they earned that month. Under it, a note names each person's <strong>biggest one-off cost</strong>: a purchase that is large and doesn't repeat under the same name in other months.</>,
      <>The by-person table, named after the month you picked (for example <strong>March 2026 by person</strong>), lists each person's income and spending in plain figures, and <strong>Net worth by person</strong> shows what each person owns and owes today.</>,
      <>A budget grid splits each category's budget by person. It lists spending categories only; income is not part of it.</>,
    ],
    tags: ["household", "family", "spending by person", "income by person", "net worth by person", "budget by person", "unassigned", "shared", "people", "add person", "one-off"],
  },
  {
    tab: "reports",
    title: "Reports",
    summary: "Income, spending, savings rate and where your money went over a period you choose, with charts and exports.",
    howTo: [
      {
        question: "How do I pick the period?",
        steps: [
          <>Choose <strong>Year to date</strong>, <strong>Last 12 months</strong>, <strong>Last 6 months</strong> or <strong>Last month</strong>.</>,
          <>Income, spending, net and savings rate update for it.</>,
        ],
      },
      {
        question: "How do I see where the money went?",
        steps: [
          <>Open <strong>Where income went</strong> and follow the Sankey diagram from your income to your biggest spending categories, with a "Left over" or "Shortfall" flow depending on which side won.</>,
          <>Open <strong>Categories by month</strong> for the table of spending by category and month.</>,
          <>On the <strong>Daily spending</strong> tab, in the heatmap, darker days are bigger spending days. Point at a day for its total, or press Tab once to enter the grid and use the arrow keys to move between days. Home and End move to the first and last day. The focused day's total appears below the grid. One big bill like rent doesn't wash the rest out.</>,
        ],
      },
      {
        question: "How do I save a report as a file?",
        steps: [
          <>Use the CSV or PDF export on this page. <strong>Print</strong> and <strong>Save as PDF</strong> include every section of the report, whichever tab is open.</>,
          <>See Exporting your data below for what each holds.</>,
        ],
      },
      {
        question: "How do I compare my household with others my age?",
        steps: [
          <>Open <strong>Reports → Comparisons</strong>.</>,
          <>Fill in <strong>Your details</strong>. Nothing you enter leaves your computer (see FAQ).</>,
        ],
      },
    ],
    more: [
      <>The report has seven tabs under the range, summary and export buttons: <strong>Where income went</strong>, <strong>Categories by month</strong>, <strong>Daily spending</strong>, <strong>Tags and people</strong> (spending by family member and by tag, and net worth by family member), <strong>Savings rate</strong> (a savings-rate trend), <strong>Year by year</strong> and <strong>Comparisons</strong>. The range, summary and export buttons are hidden on Comparisons, which has its own age-based figures.</>,
      <>Property and valuables are on the Accounts tab, and the setup-data import and export is in Settings → Data.</>,
    ],
    tags: [
      "reports", "net worth", "csv", "pdf", "savings rate", "date range", "year to date", "last 12 months", "last month",
      "category by month", "spending by member", "spending by tag", "year by year", "sankey", "income flow", "heatmap",
      "daily spending", "calendar", "comparisons", "age",
    ],
  },
  {
    tab: "settings",
    title: "Settings",
    summary: "How Vault Spend looks, your profiles and passwords, rules, privacy, reminders, seeing your money on your phone, and everything about your data.",
    howTo: [
      {
        question: "How do I switch between light and dark?",
        steps: [
          <>Choose <strong>Light, Dark or System</strong> in <strong>Settings → Display → Appearance</strong>, or at the bottom of the sidebar. Both do the same thing.</>,
          <>System follows your computer's own setting.</>,
        ],
      },
      {
        question: "How do I change the style?",
        steps: [
          <>In <strong>Settings → Display → Appearance</strong>, click the picture of <strong>Default</strong>, <strong>Futuristic</strong> or <strong>Retro</strong>.</>,
          <>With Futuristic you can also pick its glow color and how strongly it glows. <strong>Reduce motion</strong> turns off sliding and fading in every style (see FAQ).</>,
        ],
      },
      {
        question: "How do I keep separate data for separate people?",
        steps: [
          <>Under <strong>Profiles</strong>, create a profile: a completely independent data file.</>,
          <>Switch, rename or delete profiles there, or switch from the indicator in the sidebar (see FAQ).</>,
        ],
      },
      {
        question: "How do I back up, restore or move my data?",
        steps: [
          <>In the <strong>Data</strong> section, see your backup history, click <strong>Back up now</strong>, or restore any backup.</>,
          <>Choose a <strong>second copy</strong> folder to keep every backup in another place too.</>,
          <>Use <strong>Move data file</strong> to keep your data file in another folder, and the <strong>setup data</strong> template to fill in a lot at once (see FAQ).</>,
        ],
      },
      {
        question: "How do I get bill reminders with the window closed?",
        steps: [
          <>Turn on <strong>Background reminders</strong> to keep Vault Spend in the system tray.</>,
          <>Optionally start it when you sign in, so reminders arrive with the window closed.</>,
        ],
      },
      {
        question: "How do I see my money on my phone?",
        steps: [
          <>Open <strong>Settings → Data → Mobile snapshots</strong> and click <strong>Set up a phone</strong>. The guide walks you through it for iPhone or Android.</>,
          <>Your phone keeps a saved copy you can look at anywhere. It updates when your phone and computer are on the same home Wi-Fi with Vault Spend open (see FAQ).</>,
        ],
      },
    ],
    more: [
      <>Your <strong>categorization rules</strong> live here (see FAQ), with an optional live stock-price integration for the Investments tab.</>,
      <><strong>Privacy</strong> can also hide your amounts whenever the window isn't in front.</>,
      <><strong>Feature toggles</strong> can hide Apply to Debt, Split, Envelope Caps and <strong>Rollover unspent</strong> (see FAQ) everywhere they appear, turn on linking transfers automatically, and let you mark a transaction <strong>Exclude from budget</strong> (see Transactions).</>,
    ],
    tags: [
      "settings", "profiles", "data file", "backups", "live stock prices", "move data file", "appearance", "theme",
      "dark mode", "light mode", "default", "futuristic", "transparent", "retro", "rules", "categorization rules",
      "privacy", "hide amounts", "second backup", "backup copy", "background reminders", "tray", "start with windows",
      "setup data", "data", "feature toggles", "exclude from budget", "rollover unspent", "style", "light", "dark", "system",
      "mobile snapshots", "phone", "pairing",
    ],
  },
];

const REPORT_ISSUE_TAGS = ["report a bug or issue", "bug", "issue", "problem", "feedback", "support", "contact", "something wrong", "not working", "error", "suggestion"];

function tabHelpMatches(help: TabHelp, query: string): boolean {
  return matchesQuery([help.title, ...help.tags, ...help.howTo.map((h) => h.question)], query);
}

const IMPORTING_ENTRY: HelpEntry = {
  tags: ["import", "csv", "excel", "xlsx", "workbook", "ofx", "qfx", "qif", "bank", "duplicate", "auto-categorized", "folder", "watched folder", "folder imports", "folder activity", "export"],
  node: (
    <>
      <p>
        From the <strong>Transactions</strong> tab, click <strong>"Import
        transactions"</strong>:
      </p>
      <ol>
        <li>
          Pick which account the file belongs to (or create a new one on
          the spot).
        </li>
        <li>
          Choose the file exported from your bank or credit card — CSV,
          Excel workbook (.xlsx), OFX/QFX, or QIF are all supported. Older
          .xls and macro-enabled workbooks aren't: save them as .xlsx or CSV
          first. A workbook's first sheet is read, and it must hold plain
          values (no formulas).
        </li>
        <li>
          Confirm which way the amounts go. Vault Spend shows <em>money
          out as a minus amount</em>. A credit card or loan account follows
          the same rule from its own side: a charge or new debt is a minus
          amount, and a payment you make to it is a plus amount (it lowers
          what you owe). If your file shows charges as plus amounts (common
          in credit card files), choose "Flip the signs"; otherwise "Keep
          as-is." Check a payment row's sign in the preview before
          confirming. Each account remembers your answer and offers
          it again on its next import, and for a credit card whose file is
          mostly positive amounts, "Flip the signs" is suggested. Imported
          them the wrong way already? Select those rows on the Transactions
          tab and choose "Flip signs" (choosing it again undoes it).
        </li>
        <li>
          A review of every row opens in a window over the page before
          anything is saved. Rows
          that look like duplicates of something already in your transactions are
          unchecked by default (see the FAQ below) — check or uncheck any
          row, or override which account a specific row should land in.
        </li>
        <li>
          The preview also sorts out categories before anything is saved.
          Each row is filed by your rules and past choices where the app is
          at least half sure. Any row it isn't sure about appears under{" "}
          <strong>Needs a category</strong>: pick a category for it, or
          choose "Leave uncategorized." <strong>"Leave the rest
          uncategorized"</strong> does that for every row still waiting.
          The import button stays off until every checked row has a choice.
        </li>
        <li>
          Confirm the import. Choosing a category for a row also teaches the
          app that merchant, so it can file it on its own next time.
        </li>
        <li>
          A <strong>Review transactions</strong> dialog then lists the ones
          worth a look — uncategorized, a low-confidence guess, a possible
          duplicate, or an unusually large charge — with a suggested category
          to accept, change, or skip. Close it any time; it's one click away
          under <strong>Review transactions</strong> on the Transactions tab.
        </li>
      </ol>
      <p>
        The import review has three tabs: <strong>Bank categories</strong>,{" "}
        <strong>Needs a category</strong> and <strong>Transactions</strong>.
        It opens on the first one that needs your choice. Bank categories you
        matched to one of your own are used next time: a matched bank category
        isn't asked again while your category still exists. Use{" "}
        <strong>Change on the import screen</strong> to see those remembered
        choices and change them. If the category you matched to was deleted,
        the bank category is asked about again. Transactions has every row's
        checkbox and account menu; Cancel saves nothing.
      </p>
      <h3>Importing a file with unfamiliar headers</h3>
      <p>
        If a CSV's column names aren't ones Vault Spend knows, a{" "}
        <strong>Match your columns</strong> window opens before anything
        else. Pick which column is the date, which is the description and
        which is the amount (or tick the box if money in and money out are
        in separate columns). The first rows of your file are shown so you
        can check. <strong>Continue</strong> stays off until each is chosen.
        Vault Spend remembers your choice for that account, so the next
        file with the same headers skips the window. If a header changes,
        the window opens again with your earlier picks filled in. Cancel
        and nothing is imported. If the review shows the wrong amounts, use{" "}
        <strong>Change columns</strong> at the top of it to pick again before
        you import.
      </p>
      <h3>Picking up exports from a folder</h3>
      <p>
        Instead of choosing each file, you can save your bank's exports into
        one folder. Set it up in <strong>Settings → Data → Folder imports</strong>:
        choose the folder, then add an <strong>export name</strong> for each
        account — the start of the file name before its date, such as{" "}
        <code>Bank Max Checking</code> for{" "}
        <code>Bank Max Checking_2026-11-18.csv</code>,{" "}
        <code>Bank Max Checking_2026-11-11_to_2026-11-18.csv</code>,{" "}
        <code>Bank Max Checking - 2026-11-11 to 2026-11-18.csv</code> or{" "}
        <code>Bank Max Checking - Nov 11 to Nov 18, 2026.csv</code> (month
        names can be short or full). Say which
        way its amounts go and which exports count: only those dated on or
        after a day you pick, or also the ones already in the folder. Then turn
        on <strong>Watch a folder for bank exports</strong>.
      </p>
      <p>
        While the profile is open and unlocked, new exports are picked up a few
        seconds after they finish saving; ones saved while Vault Spend was
        closed are found the next time you open it. Nothing is added to your
        transactions until you review it. The <strong>Folder activity</strong>{" "}
        button above your transactions shows how many exports are waiting;
        open it and choose <strong>Review</strong> to get the same import
        review as above, with every row. <strong>Review later</strong>{" "}
        keeps it waiting. Rows already in the account and rows your bank still
        shows as pending start unticked. If the amounts come out the wrong way
        round, use <strong>Flip amount signs</strong> and tick{" "}
        <strong>Use this for future exports with this name</strong> so the next
        ones are read the same way.
      </p>
      <p>
        <strong>Folder activity</strong>, at the top of the Transactions tab,
        lists what is waiting and what happened to each recent file and why:
        an export older than your start date or than the newest one you
        imported is skipped without being opened, and the same file is never
        queued twice, even under another name. <strong>Dismiss</strong> keeps
        an export from being queued again; <strong>Review again</strong> opens
        a dismissed, imported or skipped file's review straight away, still
        checking for transactions you already have. To pick up older exports
        again, use <strong>Pick up older exports again</strong> next to the
        export name in Settings. Your files are never moved
        or changed. Vault Spend keeps its own copy for review inside this
        profile's data, so a password-protected profile protects it too. The
        folder is remembered on this computer only: on another computer,
        choose it again.
      </p>
    </>
  ),
};

const BULK_SETUP_ENTRY: HelpEntry = {
  tags: [
    "bulk",
    "setup template",
    "csv",
    "excel",
    "accounts",
    "categories",
    "budgets",
    "goals",
    "holdings",
    "investments",
    "import setup data",
  ],
  node: (
    <>
      <p>
        If you'd rather set up accounts, categories, budgets, goals, and
        investment holdings in bulk instead of one at a time through the
        UI, use the two buttons in <strong>Settings → Data → Setup data</strong>:
      </p>
      <ul>
        <li>
          <strong>"Download setup template"</strong> saves one CSV file
          with a section for each of Accounts / Categories / Budgets /
          Buckets (your goals) / Holdings, with one example row in each section to show
          the expected columns. Opens and saves fine in Excel.
        </li>
        <li>
          Open it, delete the example rows, fill in your own (keep the
          section titles and column headers as they are), and save.
        </li>
        <li>
          <strong>"Import setup data"</strong> reads the file back in and
          shows you a review screen — anything that already exists is
          flagged, and you choose what to actually apply before anything is
          written.
        </li>
        <li>A blank "Period" on a budget row defaults to the current month.</li>
        <li>
          A Holdings row's Account must match an existing account's name
          exactly (case-insensitive) — a row whose account isn't found is
          flagged on the review screen and skipped, not partially created.
        </li>
      </ul>
    </>
  ),
};

const EXPORT_ENTRIES: HelpEntry[] = [
  {
    tags: ["export", "csv", "reports"],
    node: (
      <li>
        <strong>"Export CSV"</strong> on Transactions exports all matching rows,
        including rows beyond Show more. Reports exports account balances and the current budget.
        CSV files are plain text. To reduce spreadsheet formula interpretation, risky text gets
        a leading apostrophe; that character may be visible and remains when reimported.
        Amounts keep their decimal values. Use database backups to preserve exact profile data.
      </li>
    ),
  },
  {
    tags: ["export", "pdf", "print"],
    node: (
      <li>
        <strong>"Save as PDF"</strong> asks where to save a PDF of the
        current Reports view, and Windows asks before it replaces a file that
        already exists. <strong>"Print"</strong> opens your system print
        window for a paper copy. On a computer without "Save as PDF", the
        single <strong>"Print / Save as PDF"</strong> button opens the print
        window — choose "Save as PDF" there to get a file.
      </li>
    ),
  },
];

type FaqEntry = {
  question: string;
  tags: string[];
  answer: ReactNode;
  /** Said instead on a phone, where the computer's answer would be wrong. */
  phoneAnswer?: ReactNode;
  computerOnly?: boolean;
};

const FAQ_ENTRIES: FaqEntry[] = [
  {
    question: "How do I set up mobile snapshots on my phone?",
    tags: ["mobile snapshots", "phone", "pairing", "qr", "wifi", "wi-fi", "certificate", "trust", "local address"],
    answer: <>
      <p>Start on your computer: open <strong>Settings → Data → Mobile snapshots → Set up a phone</strong>. Choose iPhone or Android and follow the guide. Keep Vault Spend open and your phone on the same private home network; the computer can use Ethernet.</p>
      <p>Scan the setup QR with your phone Camera to open the certificate instructions. Download the public certificate, then verify the actual file against the full fingerprint shown on your computer before installing it. A matching name or text on the download page is not proof. If your phone cannot show the fingerprint, use <strong>Export certificate for direct transfer</strong> in the guide and a transfer method you control instead.</p>
      <p>Install the verified certificate in phone Settings. iPhone also needs its trust switch enabled under General → About → Certificate Trust Settings. The guide gives the phone-specific steps. Trusting this certificate lets your browser trust certificates signed by this Vault Spend installation; remove it from phone Settings when you stop using it.</p>
      <p>Open the secure viewer without a certificate warning. If using a home-screen shortcut, add and open it before pairing; it may have separate saved data. On the computer, create the pairing QR. Request access from your phone, then approve that phone and choose its profiles on the computer. Wait for the first saved snapshot and <strong>Ready offline</strong>.</p>
      <p>The guided address ends in .local and can keep the same browser location when the computer's address changes on its selected network. Some networks block local discovery. Changing the viewer name or port, or moving from an old IP address, creates a separate saved-data location: pair and download again. Do not bypass a certificate warning or turn off router security to force a connection.</p>
    </>,
  },
  {
    question: "Can I use mobile snapshots away from my computer?",
    tags: ["mobile snapshots", "phone", "offline", "saved snapshot", "ready offline", "timestamp", "refresh", "remember access"],
    answer: <>
      <p>Yes, after a snapshot is saved and the phone says <strong>Ready offline</strong>. Open the same browser or home-screen shortcut to see that saved copy. Check its saved date and time; it is not a live balance when you are away from the desktop.</p>
      <p>To refresh, connect both devices to the same private home network and keep Vault Spend open with the requested profile active and unlocked. The phone cannot unlock or switch desktop profiles. To refresh another profile, open it on the desktop first. A failed refresh keeps the previous saved copy and its timestamp.</p>
      <p>The lightweight viewer has Overview, Accounts, Budget, Reports and Calculators. It shows account balances, investment totals and gains or losses, your full saved budget and report summaries. It does not include the full transaction list or individual holdings. Calculator inputs stay on the phone and do not change desktop finances.</p>
      <p>Access is remembered in the browser you paired. Someone using your unlocked phone may be able to read its saved data. The saved snapshots are encrypted, but this does not add a separate phone password prompt. Private browsing, clearing website data, removing a shortcut or browser storage cleanup can remove saved copies. If data is lost, reconnect, pair if needed and save again. Check offline reopening before relying on it.</p>
    </>,
  },
  {
    question: "How do I stop phone access or remove mobile snapshots?",
    tags: ["mobile snapshots", "phone", "revoke", "forget this phone", "remove profile", "disable mobile access", "remove certificate"],
    answer: <>
      <p>On the desktop, <strong>Disable mobile access</strong> stops connections. <strong>Revoke phone</strong> blocks that phone from future downloads; <strong>Remove profile access</strong> blocks future downloads of just that profile. None of these can erase a copy already saved on a phone.</p>
      <p>On the phone, <strong>Forget this phone</strong> removes its saved snapshots, encryption keys and remembered access. If the desktop is reachable, it also revokes the browser connection. If you forget while offline, revoke the phone on the desktop too. Removing one saved profile only removes that profile's local copy; it does not revoke its desktop permission.</p>
      <p>Locking the desktop profile prevents refresh until it is unlocked. Changing its password does not revoke an approved phone; use Revoke phone to stop future downloads. Neither action erases an approved offline phone copy. No desktop control can remotely erase that copy. If a phone is lost, revoke its future access and use your phone's own lost-device controls.</p>
      <p>When you stop using the viewer, remove this installation's certificate from phone Settings too. On iPhone, remove its profile under General → VPN &amp; Device Management. Android names vary; remove only the Vault Spend certificate from user credentials. Forgetting website data does not remove the certificate. <strong>Reset mobile trust</strong> on the computer revokes all phones and creates a new installation identity; every phone must trust the replacement and pair again.</p>
    </>,
  },

  {
    question: "How does password protection work?",
    tags: [
      "password",
      "protection",
      "password protection",
      "recovery key",
      "recover",
      "locked",
      "lock",
      "encryption",
      "encrypt",
      "profile",
      "backup",
      "export",
      "change password",
      "regenerate",
      "remove protection",
      "vaultspend package",
      "portable",
      "move to another computer",
    ],
    answer: (
      <>
        <p>
          Password protection encrypts a profile&apos;s data on disk and asks for its password whenever you open it.
          Each profile is protected on its own, so you can protect some and leave others as they are. Turn it on under{" "}
          <strong>Settings → Profiles &amp; security → Password protection</strong> (<strong>Turn on password protection</strong>), or tick the
          protection box when you add a new profile. Setup shows a one-time recovery key and only finishes once you
          have typed two of its groups back, so you know it was saved. Profile names and icons stay visible so you can
          choose which profile to unlock.
        </p>
        <p>
          Lock a profile any time with <strong>Lock profile</strong> in the profile switcher (or the command palette);
          it can also lock itself, see &quot;When does a protected profile lock automatically?&quot; below. Under
          Settings → Profiles &amp; security → Password protection you can change the password (which issues a new recovery key), regenerate the
          recovery key, or remove protection.
        </p>
        <p>
          A protected profile exports as a <strong>.vaultspend</strong> folder: the encrypted data, its key file and a
          manifest. On any computer running Vault Spend, Windows or macOS, choose <strong>Use existing file</strong>{" "}
          when adding a profile, pick that folder and enter the password. Keep the files in the folder together.
          Protection secures stored data, but it cannot protect information while the profile is unlocked from
          malware, an administrator, or someone viewing the screen. Versions of Vault Spend before 1.2.8 can&apos;t
          open a protected profile.
        </p>
      </>
    ),
  },
  {
    question: "What if I forget my password or lose my recovery key?",
    tags: ["forgot password", "forgotten password", "lost recovery key", "recovery key", "recover", "reset password", "locked out", "password protection"],
    answer: (
      <>
        <p>
          On the lock screen, choose <strong>Forgot your password?</strong> and enter your recovery key to choose a
          new password; a new recovery key is issued at the same time, so save that one. The password and the recovery key are each enough
          to get in, and nothing else is: Vault Spend cannot reset either for you, and there is no back door.
        </p>
        <p>
          If you have lost the recovery key but can still unlock the profile, regenerate it under{" "}
          <strong>Settings → Profiles &amp; security → Password protection</strong>. If you have neither the password nor the recovery key, the
          profile&apos;s data can&apos;t be read, and the profile can only be removed from the profile list. That
          removes the list entry only; its files stay on disk untouched, so deleting them is up to you.
        </p>
      </>
    ),
  },
  {
    question: "Which copies of my data stay unencrypted?",
    tags: ["plaintext copies", "plaintext", "unencrypted", "csv", "export", "second copy", "second folder", "leftover", "original file", "safety copy", "password protection"],
    answer: (
      <>
        <p>
          Turning protection on makes a new encrypted file and leaves the original, unprotected file and its older
          backups where they were, still readable by anyone with access to this computer. Settings then shows a{" "}
          <strong>Plaintext files left behind</strong> card with <strong>Delete plaintext copies now</strong> and{" "}
          <strong>Keep for now</strong>. Older unprotected copies in your second backup folder are only deleted if you
          tick the box for them. It asks before deleting, because deleted copies can&apos;t be recovered.
        </p>
        <p>
          The button deletes the file that turning protection on replaced, the backups beside it and, if you tick the
          box, copies in your second backup folder, and only while they are still as you left them. Older files from a
          move or restore made with this version or later, and anything that has changed, can&apos;t be reached or can&apos;t be confirmed as
          yours, are listed under <strong>Check these yourself</strong> for you to delete.
        </p>
        <p>
          Some copies can&apos;t be checked this way: if you turned protection on in an earlier version, the replaced file
          and the backups beside it, and second-folder copies too old to say which profile made them. If other profiles or
          computers have used the same folder, some of the backups the button deletes could be theirs.
        </p>
        <p>
          Before turning protection on, you may want a separate plaintext safety copy of your data (for example an
          export) kept somewhere private, and you should never delete the only backup you can open. Backups and Vault
          Spend package exports made after protection stay encrypted, including copies in the second backup folder,
          which travel with their key file. CSV exports are always plain text, so Vault Spend warns before creating
          one, and any plain file you make or keep yourself is outside protection.
        </p>
      </>
    ),
  },
  {
    question: "Can I restore an old backup after changing my password?",
    tags: ["old password", "older password", "restore", "backup", "change password", "restore backup", "protected backup"],
    answer: (
      <p>
        It depends where the backup is. Changing the password re-protects the backups in the profile&apos;s own
        backups folder, so those open with the new password. A backup copy you kept somewhere else, or set aside
        before the change, still needs the older password it was made under: restoring it asks for that password, and
        once restored, that older password is the profile&apos;s current password again, with the recovery key that
        came with it. Restoring first backs up your current data, so it can be undone.
      </p>
    ),
  },
  {
    question: "When does a protected profile lock automatically?",
    tags: [
      "automatic lock",
      "automatic locking",
      "auto-lock",
      "auto lock",
      "idle",
      "inactivity",
      "timeout",
      "tray",
      "focus",
      "windows session",
      "windows lock",
      "sleep",
      "suspend",
      "lock screen",
    ],
    answer: (
      <>
        <p>
          Automatic locking is set for each protected profile under{" "}
          <strong>Settings → Profiles &amp; security → Password protection → Automatic locking</strong>. By default a profile locks after 15
          minutes without activity (choose Off, 1, 5, 15, 30 or 60 minutes). A 10-second warning appears first with a{" "}
          <strong>Stay unlocked</strong> button; when the lock happens, anything you were typing but hadn&apos;t saved
          is discarded.
        </p>
        <p>
          Two more triggers are on by default: <strong>Lock when hidden to the tray</strong> (when the tray option is
          on) and <strong>Lock when Windows locks or sleeps</strong>. <strong>Lock when the window loses focus</strong>{" "}
          is off by default; turn it on if switching to another app should lock the profile. macOS has no equivalent
          of the Windows lock/sleep trigger, so that option is Windows-only. Locking closes the profile&apos;s data connection and returns to the password
          screen, taking a backup first if one is due.
        </p>
      </>
    ),
  },
  {
    question: "Which open-source components does Vault Spend include?",
    tags: ["third-party notices", "notices", "license", "licenses", "open source", "sqlcipher", "openssl", "encryption library", "credits"],
    answer: (
      <>
        <p>
          Vault Spend encrypts protected profiles with SQLCipher, which is built on SQLite and uses OpenSSL. Their
          license and copyright notices are included here in full, so you can read them offline. Icon credits are in
          Settings → About.
        </p>
        <details className="third-party-notices">
          <summary>Read third-party notices</summary>
          <pre>{thirdPartyNotices}</pre>
        </details>
      </>
    ),
  },
  {
    question: "Where can I read the legal notice?",
    tags: ["legal notice", "legal", "disclaimer", "terms", "conditions", "warranty", "liability", "privacy", "license", "mit", "advice", "estimates"],
    answer: <LegalNoticeHelp />,
  },
  {
    question: "Do bill reminders work while a profile is locked?",
    tags: ["reminders", "reminder", "bill reminders", "locked", "notification", "privacy", "tray", "quit", "maintenance", "recurring"],
    answer: (
      <>
        <p>
          Reminders need Vault Spend to be running. With the tray option on, closing the window keeps it running, and
          choosing Quit from the tray menu stops reminders. While a protected profile is locked, or no profile is
          open, a reminder only says &quot;A bill is due soon in&quot; that profile&apos;s name: no bill name and no
          amount. It comes from the upcoming bills Vault Spend already knew about the last time that profile was
          open, so it does not work out new recurrences while locked.
        </p>
        <p>
          When a profile is open, an unprotected one names the bill; a protected one does so only if you turn on{" "}
          <strong>Show bill names in reminders</strong> in Settings → Features. Routine housekeeping, such as rolling a month
          forward, a goal's automatic monthly contribution and the daily portfolio snapshot, also waits until you unlock
          and then runs.
        </p>
      </>
    ),
  },
  {
    question: "How do the age-based comparisons in Reports work?",
    tags: ["comparisons", "compare", "age", "peers", "benchmark", "income", "savings", "investments", "debt", "spending", "census", "survey", "gross", "take-home", "median", "unavailable"],
    answer: (
      <>
        <p>
          <strong>Reports → Comparisons</strong> lines your income, savings, investments, debt and household spending up
          against official figures from public surveys for people your age. You enter an exact age or an age range once; each card then
          says which survey age group and which people it describes, because every survey draws its own groups. Where
          your range covers several survey age groups you pick the one to compare with, and where none matches a
          closely-related group is used only with a clear Approximate warning.
        </p>
        <p>
          <strong>Income is before tax.</strong> The official incomes are before tax too, so you type your own; Vault Spend never
          guesses it from your take-home pay. Savings, investments and debt come from your accounts in Vault Spend once you
          confirm they are complete, and you can classify accounts or enter a total yourself in the{" "}
          <strong>Your details</strong> panel under the cards on that same page.
        </p>
        <p>
          <strong>Each person&apos;s income.</strong> Everything is compared for your household as a whole. If you enter
          income separately for each person, the Income card&apos;s Explore view also shows each person&apos;s own pay next
          to the typical pay of people their age.
        </p>
        <p>
          The official figures are middle values or averages from past surveys, brought up to the latest prices on file. The
          difference shown is how far you are from that figure, not where you rank. Some official figures only describe
          people who hold the item (a retirement account, a mortgage), and those are labelled; if you hold none, the
          card says it is not comparable instead of comparing you with zero. When the reference data has no figure for a
          comparison, its card says so and nothing is substituted. Everything is calculated on your computer; nothing you enter is uploaded to an online service, and Hide amounts covers these figures too.
        </p>
        <p>
          <strong>Spending</strong> is compared with the U.S. Bureau of Labor Statistics&apos;
          average yearly spending for households whose main earner is your age. It is an average, not a median, so a
          few high spenders pull it up, and it counts insurance and pension contributions as spending. Use the yearly
          total you track here, or type one in <strong>Your details</strong>.
        </p>
      </>
    ),
  },
  {
    question: "Is my data private?",
    tags: ["privacy", "data", "local", "cloud", "security", "offline", "account", "network", "internet", "updates", "live prices"],
    answer: (
      <p>
        Yes. Each profile&apos;s data is stored in files on your own computer, created fresh the first time you
        launch the app. No financial data is uploaded to an online service, so a fresh install on someone else&apos;s computer
        starts completely empty. Statements are read on your computer: an uploaded statement is never sent anywhere. There is no online service account. If you enable mobile snapshots, approved phones receive copies directly over your private local network.
        A browser's copy is read-only. The phone app keeps a full copy, and can change your computer's data only if you allow
        changes from that phone. The phone viewer uses local files and makes no cloud or CDN requests. Text uses local fonts. Separately, desktop internet requests do not carry your transactions, balances or account names: it checks GitHub for a newer version when it opens, and it fetches live
        investment prices only if you set up a price provider. The legal notice lists them in full. You can also
        password-protect any profile (see above).
      </p>
    ),
  },
  {
    question: "How do I update Vault Spend?",
    tags: ["update", "upgrade", "new version", "newer version", "download", "installer", "banner", "signed", "release", "cancel update"],
    answer: (
      <>
        <p>
          When you open Vault Spend it checks GitHub for a newer version. If there is one, a banner appears across the top of the
          window. Click <strong>Check signed update</strong>: Vault Spend then checks that the installer really comes from Vault Spend
          before you can use it. If that check passes, click <strong>Download update</strong>. You will see the progress, and{" "}
          <strong>Cancel update</strong> stops it at any point.
        </p>
        <p>
          When the download has finished and been checked, click <strong>Open verified installer</strong>. It asks you to confirm, then
          opens the installer, so close Vault Spend when the installer asks you to. On a Mac, finish the installation from the disk image.
        </p>
        <p>
          If Vault Spend cannot check the update, you can still click <strong>View release</strong> to open the official download page
          and install it yourself. <strong>Dismiss</strong> hides the banner for that version.
        </p>
      </>
    ),
  },
  {
    question: 'I got a "Windows protected your PC" warning — is this safe?',
    computerOnly: true,
    tags: ["windows", "smartscreen", "warning", "install", "security", "unsigned"],
    answer: (
      <p>
        That's Windows SmartScreen, and it appears because this installer
        isn't signed with a certificate Microsoft already recognizes — it
        doesn't mean anything is actually wrong. Click "More info," then
        "Run anyway."
      </p>
    ),
  },
  {
    question: 'Windows says "An Application Control policy has blocked this file" — what now?',
    computerOnly: true,
    tags: ["windows", "smart app control", "application control", "blocked", "install", "installer", "security", "unsigned"],
    answer: (
      <>
        <p>
          Your computer has Smart App Control turned on. It only allows programs that carry a paid code-signing certificate, and
          Vault Spend&apos;s installer doesn&apos;t have one yet, so Windows won&apos;t run it. This message has no &quot;Run anyway&quot;
          option.
        </p>
        <p>
          For now, Vault Spend can&apos;t be installed on a computer with Smart App Control on. You can see the setting in{" "}
          <strong>Windows Security → App &amp; browser control → Smart App Control</strong>. Turning it off is your choice, but once
          it is off, Windows can only turn it back on by reinstalling Windows, so we don&apos;t recommend changing it just for Vault
          Spend.
        </p>
        <p>
          This is different from the blue &quot;Windows protected your PC&quot; message (SmartScreen), where you can click{" "}
          <strong>More info</strong>, then <strong>Run anyway</strong>.
        </p>
      </>
    ),
  },
  {
    question: "Will I get a reminder before a bill is due?",
    phoneAnswer: (
      <p>
        Turn on <strong>Settings → Features → Bill reminders → "Remind me about bills"</strong> and your phone sends a
        notification at 9:00 in the morning, 3 days before a bill on the Recurring page is due. Each reminder is set up
        while you use Vault Spend, so open it now and then.
      </p>
    ),
    tags: ["reminder", "notification", "bill", "recurring", "due date", "alert", "tray", "background", "startup", "autostart"],
    answer: (
      <p>
        If a recurring bill (Recurring tab) is due within 3 days, Vault
        Spend shows a native Windows notification when you open the app.
        To get them while the window is closed, turn on{" "}
        <strong>Settings → Features → Background reminders → "Keep Vault Spend running
        in the tray"</strong>: closing the window then hides it to the
        system tray instead of quitting (the tray icon's menu opens it again
        or quits for real), and you can also have it start hidden when you
        sign in to Windows. It's off by default, and with it off nothing
        runs — or can notify you — while the app is closed.
      </p>
    ),
  },
  {
    question: "Can Vault Spend alert me about my budgets, balance or large charges?",
    tags: ["alert", "alerts", "notification", "budget alert", "low balance", "large charge", "trial", "renewal", "reminder"],
    answer: (
      <>
        <p>
          Yes. Under <strong>Settings → Features</strong>, in the bill reminders card, turn on any of{" "}
          <strong>Budget alerts</strong> (a budget reaches 80% of its amount, 90% if it has Warn at 90%, or goes over),{" "}
          <strong>Low balance alerts</strong> (the forecast for the next 30 days drops below your Safe to spend buffer,
          or below zero without one) and <strong>Large charge alerts</strong> (an unusually large charge from the last 7
          days). All three are off until you turn them on. Each thing is told to you once, and no alert shows an amount.
        </p>
        <p>
          They are checked while you use Vault Spend; on a computer also while it is running in the tray. A
          password-protected profile that is locked sends none, and unlocked it names nothing unless{" "}
          <strong>Show bill names in reminders</strong> is on.
        </p>
        <p>
          A trial or renewal with a reminder set (see the Recurring page) is announced that many days before, as long as
          bill reminders are on.
        </p>
      </>
    ),
  },
  {
    question: "What happens if I import the same file twice?",
    tags: ["import", "duplicate", "fingerprint", "csv", "re-import"],
    answer: (
      <p>
        Every transaction is fingerprinted from its date, description,
        amount, and account. An exact repeat is flagged as a likely
        duplicate in the import preview and left unchecked by default, so
        re-importing the same statement won't create doubled entries unless
        you explicitly check it back in. A transaction you added by hand is
        different: the review offers to match the bank&apos;s row with it.
      </p>
    ),
  },
  {
    question: "I added a purchase by hand. How do I stop it being counted twice?",
    tags: ["added by hand", "same purchase", "keep both", "match", "matching", "double", "counted twice", "duplicate", "pending", "looks like one you added", "import"],
    computerOnly: true,
    answer: (
      <>
        <p>
          Import your bank file as usual. A row with the same account and amount, dated within 7 days of a transaction
          you added by hand, is marked <strong>Looks like one you added</strong>.
        </p>
        <p>
          Choose <strong>Same purchase</strong> to keep one transaction: it takes the bank&apos;s date and description,
          and keeps your category, note, tags, splits and receipts. Choose <strong>Keep both</strong> if they are two
          different purchases. <strong>Import</strong> stays off until every ticked suggestion has an answer.
        </p>
        <p>
          Rows your bank still shows as pending start unticked. You can tick one and match it, and the posted row can be
          matched again later. Only transactions added by hand, or imported while still pending, from this version on are
          suggested.
        </p>
      </>
    ),
  },
  {
    question: "How do I attach a receipt to a transaction?",
    tags: ["receipt", "receipts", "attach", "attachment", "paperclip", "photo", "pdf", "document", "picture"],
    computerOnly: true,
    answer: (
      <>
        <p>
          Open the <strong>⋯</strong> menu on the row, choose <strong>Receipts</strong>, then <strong>Add receipt</strong>.
          You can also add one while adding a transaction by hand.
        </p>
        <p>
          JPG, PNG and PDF files work. A PDF can be up to 10 MB and a photo up to 40 MB; large photos are made smaller, and
          a profile can hold 250 MB.
          Rows with a receipt show a paperclip; to list only those, open <strong>More filters</strong> and tick{" "}
          <strong>Has receipts</strong>. From the same window you can view a receipt, save a copy or remove it.
        </p>
        <p>
          Receipts are included in backups and full copies (<strong>Export a copy</strong>), but not in CSV exports, and
          aren&apos;t sent to phones. Only the 5 most recent backups are kept. A deleted transaction&apos;s receipts are
          removed when you open the profile a day or more after deleting it.
        </p>
      </>
    ),
  },
  {
    question: "Can Vault Spend pick up my bank exports from a folder?",
    tags: ["folder import", "folder imports", "watch folder", "watched folder", "automatic import", "bank export", "export name", "folder activity", "download"],
    computerOnly: true,
    answer: (
      <p>
        Yes. Open <strong>Settings → Data → Folder imports</strong>, choose the folder, add an <strong>export name</strong>{" "}
        for each account (the start of the file name before its date), then turn on{" "}
        <strong>Watch a folder for bank exports</strong>. Nothing is added until you choose <strong>Review</strong> under{" "}
        <strong>Folder activity</strong> on the Transactions page and import it. <strong>Importing transactions</strong>{" "}
        on this page has the details.
      </p>
    ),
  },
  {
    question: "How do I keep a one-off or paid-back expense out of my budget?",
    tags: ["exclude from budget", "exclude", "not in budget", "reimburse", "reimbursement", "paid back", "one-off", "work expense", "medical"],
    answer: (
      <p>
        Turn on <strong>Exclude from budget</strong> in <strong>Settings → Features → Feature toggles</strong>. Then
        choose <strong>Exclude from budget</strong> in the row&apos;s <strong>⋯</strong> menu, or tick several rows and use
        the button above the table. The Budget page no longer counts it, but it still shows in Reports, Cash Flow and your
        balances. <strong>Include in budget</strong> counts it again.
      </p>
    ),
  },
  {
    question: "How do I keep track of a free trial or a subscription renewal?",
    tags: ["free trial", "trial", "renewal", "subscription", "cancel", "cancel page", "decide by", "recurring", "reminder"],
    answer: (
      <p>
        On the Recurring page, click <strong>Trial &amp; renewal</strong> on the item&apos;s row. Note when the trial ends,
        how much notice canceling needs, when you want a reminder and where to cancel; all of it is optional. The row then
        says when to decide, <strong>Open cancel page</strong> takes you to the address you saved, and the Dashboard lists
        it in the week before. Vault Spend never cancels anything for you.
      </p>
    ),
  },
  {
    question: "Can I put my reports on the Dashboard?",
    tags: ["dashboard", "add widget", "pin to dashboard", "report card", "cards", "customize", "full detail", "open full report", "size"],
    answer: (
      <p>
        Yes. Open the <strong>Layout</strong> menu, choose <strong>Customize</strong>, then <strong>+ Add widget</strong>,
        which is grouped by page and can be searched. Many pages also have <strong>Pin to Dashboard</strong> buttons.
        In Customize, most cards have a <strong>Size</strong> menu, and some can show <strong>Summary</strong> or{" "}
        <strong>Full detail</strong>. <strong>Open full report</strong> on a card takes you to its page.
      </p>
    ),
  },
  {
    question: "Can I see the numbers behind a chart?",
    tags: ["show values", "hide values", "chart", "graph", "table", "numbers"],
    answer: (
      <p>
        Some charts in Reports, Cash Flow, Investments and Household have a <strong>Show values</strong> button that lists
        their numbers in a table. <strong>Hide values</strong> closes it.
      </p>
    ),
  },
  {
    question: "Is there an iPhone app, and how do I sync it with my computer?",
    tags: ["iphone", "phone app", "ios", "sync", "sync now", "pair", "face id"],
    answer: (
      <p>
        Yes. The iPhone app is separate from the Windows and Mac download and keeps its own copy of your data. It stays in
        step with your computer over your home Wi-Fi; <strong>Sync now</strong> is under <strong>Settings → Data → Your
        computer</strong> on the phone. To set it up, follow <strong>Sync your phone and computer</strong> on this page.
      </p>
    ),
  },
  {
    question: "Does Vault Spend suggest payees as I type?",
    tags: ["payee", "payees", "suggestion", "autocomplete", "add transaction", "store", "merchant"],
    answer: (
      <p>
        Yes. In <strong>Add transaction</strong>, payees you have used before are offered as you type the description.
        Picking one also fills in the category you usually give it, unless you have already chosen one.
      </p>
    ),
  },
  {
    question: "How do I log out or switch to another profile?",
    tags: ["log out", "logout", "sign out", "switch profile", "profile", "lock"],
    answer: (
      <p>
        Use the profile menu in the sidebar. <strong>Log out</strong> closes your profile and returns you to the list of
        profiles; if something isn&apos;t saved, you are asked first. You can also switch profiles from the same menu.
      </p>
    ),
  },
  {
    question: "How does auto-categorization work?",
    tags: ["categorization", "category", "rules", "learning", "classifier", "auto", "uncategorized"],
    answer: (
      <p>
        New transactions are matched against rules first — an exact
        merchant match, or a pattern Vault Spend has learned from a category
        you've corrected before. Once you've made at least 10 corrections, a
        lightweight classifier also kicks in for transactions the rules
        don't cover. Anything neither can confidently place is left
        Uncategorized rather than guessing — setting it yourself teaches the
        app for next time. Rules compare merchant names, ignoring store numbers, punctuation and card-processor prefixes such as "SQ *", so a rule learned from one Speedway also covers the others. If a merchant has been filed under more than one category, its rule still suggests your most recent choice but marks it Unsure, so it lands in the Review transactions list instead of being applied silently. Every rule, built-in and learned, is listed in{" "}
        <strong>Settings → Features → Categorization rules</strong>, where you can add,
        edit, or delete them; before a new rule is saved you'll see how many
        existing transactions it would change and can apply it to them right
        there. The list scrolls inside its own box and can be sorted by any
        column and narrowed by text or by category. A rule never overrides a
        category you set yourself. After you fix one transaction's category,
        you'll be offered to apply the rule to other identical transactions
        too. Importing a file that has its own Category column never adds
        categories on its own: any name you don't already have is listed on
        the review screen, where you can use one of your own categories for
        it, add it as a new one, or let the app guess from your rules. When
        you use one of your own categories for a name, the app remembers
        that choice for your next import, from any account; you can change it
        there each time. Letting the app guess is not remembered: if your bank
        uses that name again, the review screen asks again.
      </p>
    ),
  },
  {
    question: "How does Vault Spend suggest recurring items?",
    tags: ["recurring", "suggested", "bills", "subscriptions", "auto-detect"],
    answer: (
      <p>
        The Recurring tab's "Suggested" section looks for a merchant and
        amount that's repeated at least 3 times on a roughly consistent
        schedule (weekly, biweekly, monthly, or annual) but isn't on
        your list yet. Add it with one click to start it, or dismiss it if it's not
        actually recurring — a dismissed suggestion won't reappear.
      </p>
    ),
  },
  {
    question: "What is a linked transfer, and why link one?",
    tags: ["transfer", "link", "unlink", "savings", "credit card payment", "between accounts", "double count", "auto-link", "automatic"],
    answer: (
      <p>
        Moving $500 from checking to savings creates two transactions — one
        out, one in. Left alone they'd count as $500 of spending <em>and</em>{" "}
        $500 of income. Linking them tells Vault Spend they're one move
        between your own accounts, so neither counts (whatever category they
        carry), and they show as a single "A → B" row. Vault Spend suggests
        pairs with equal amounts, opposite directions, in different accounts,
        within 3 days of each other; you can also tick any two rows and
        choose "Link as transfer", and unlink from the row at any time.
        Anything categorized "Transfer" is treated the same way.
      </p>
    ),
  },
  {
    question: "Can Vault Spend link transfers for me?",
    tags: ["transfer", "link", "auto-link", "automatic", "auto-linked", "review", "unlink", "looks right"],
    answer: (
      <p>
        Yes, if you turn it on: Settings → Features → Feature toggles → "Link matching
        transfers automatically" (off by default). It only links a pair that
        is clear-cut — equal amounts, opposite directions, different accounts,
        within 3 days, and no other possible match for either side. Anything
        ambiguous (say, one $500 out and two $500 deposits) stays in "possible
        transfers" for you to decide. Turning it on also links the clear-cut
        pairs already in your transactions, and it runs after every import and every
        transaction you add. Each automatic link appears under "N auto-linked
        — review" on Transactions: choose "Looks right" to clear it from the
        list (the link stays) or Unlink if it isn't a transfer — that pair
        won't be linked automatically again, though it can still be linked by
        hand.
      </p>
    ),
  },
  {
    question: "How do the accumulation & projection numbers for a Roth or 529 work?",
    tags: [
      "accumulation",
      "projection",
      "roth",
      "ira",
      "529",
      "contributions",
      "cash invested",
      "worth now",
      "growth",
      "withdraw",
      "withdraw month",
      "return",
      "inflation",
      "today's dollars",
      "spread",
      "drawdown",
      "investment account",
    ],
    answer: (
      <>
        <p>
          Open an investment account's own page (click its row on the Accounts
          tab, or the account's name in the "Accumulation & projection" card on
          the Investments tab). <strong>Cash invested</strong> is the deposits
          you've logged on that account — every money-in counts, and money out
          is shown separately and lowers the net. <strong>Worth now</strong> is
          the same figure the Accounts tab shows, and <strong>Growth</strong>{" "}
          is worth minus what you put in. "What was counted" lists it month by
          month; a month with no deposit shows $0.00.
        </p>
        <p>
          The plan below it has a monthly amount (it starts at your average over
          the last 6 complete months — fewer if the account is newer; type
          another figure to override it, or choose "Reset to average"), an
          assumed annual return %, and a withdraw month. Vault Spend keeps
          investing that flat amount, compounding monthly, and shows what the
          account would be worth at the withdraw month as a dashed line on the
          chart. Fill in "Spread over" a number of years to see the yearly
          withdrawals instead of one lump (each year takes the balance divided
          by the years left). Turn on "Show projected figures in today's
          dollars" to discount the projection by the inflation % — one setting
          shared by every account, 3% to start.
        </p>
        <p>
          The Worth line on the chart only starts the first day Vault Spend
          recorded the account's value (it records it each day you open the
          app), so earlier months aren't drawn and nothing is estimated. The
          projection is an estimate from the numbers you give it, not a
          promise; try a lower return to see how much it moves.
        </p>
      </>
    ),
  },  {
    question: 'What does "Safe to spend" mean?',
    tags: ["safe to spend", "payday", "paycheck", "buffer", "bills", "dashboard", "recurring"],
    answer: (
      <p>
        It's your checking and savings balance, minus every Recurring bill
        due between now and your next Recurring paycheck (a bill due today or
        on payday counts), minus an optional buffer you choose to keep. It
        needs your bills and paycheck on the Recurring tab — without a
        paycheck it counts every bill in the next 45 days instead. It's a
        planning guide, not a guarantee: it doesn't know about a one-off
        expense that isn't on your Recurring list.
      </p>
    ),
  },
  {
    question: "Can I fix a transaction's category after the fact?",
    tags: ["category", "correct", "fix", "recategorize", "bulk edit"],
    answer: (
      <p>
        Yes, several ways: the category dropdown on any Transactions row;
        selecting several rows and using the Transactions tab's bulk-edit bar to
        recategorize them all at once; or, from the Budget page, clicking a
        category name to see every transaction behind that month's number
        and fixing any of them right there (individually or in bulk).
      </p>
    ),
  },
  {
    question: "How do I change lots of transactions at once?",
    tags: ["select all", "bulk", "many", "250", "show more", "load more", "batch"],
    answer: (
      <p>
        On the Transactions tab, filter to the rows you want, then tick the box at the top of the
        table. That selects every matching row, including ones further down that aren&apos;t shown
        yet. A change can apply to at most 250 transactions at a time, so with more than that it
        selects the first 250 and says so: make your change, then tick the box again for the next
        250. The table shows rows a few at a time; use <strong>Show 50 more</strong> under it (or
        pick 25, 50 or 100 at a time) to see further down. To move a lot of transactions to another
        account in one go, press <strong>Select all … to move</strong> next to that note: it selects
        every match (up to 10,000), and with more than 250 selected the only thing you can do is
        <strong> Move to account</strong>.
      </p>
    ),
  },
  {
    question: "How do budgets carry forward month to month?",
    tags: ["budget", "carry forward", "monthly", "rollover", "cap"],
    answer: (
      <p>
        A new month starts from whatever the closest earlier month had set
        for each category, so you don't need to re-enter every line every
        month. Changing the current month's amount never changes a past
        month's numbers. This copy happens the first time you open a given
        month — so if you browse ahead to a future month before finishing
        your edits (amount, group, or "Warn at 90%") in the current
        one, that future month locks in whatever the current month looked
        like at that moment and won't retroactively pick up later changes.
        Finish editing the current month first, then move forward.
      </p>
    ),
  },
  {
    question: "What does a goal's \"Auto-contribute monthly\" do?",
    tags: ["auto-contribute", "sinking fund", "goal", "monthly", "automatic", "insurance", "gifts"],
    answer: (
      <p>
        It sets money aside for the goal every month, for a cost that comes
        once a year or so — insurance, gifts, an annual subscription — and is
        easier to save for a little at a time than all at once. The next time you open the app
        after a new calendar month starts, Vault Spend logs that amount as a
        contribution automatically (you'll see a one-time notice naming
        which goals received it) — at most once per goal per month, and
        independently of any manual contribution you also log that month,
        so the two never skip or double up on each other.
      </p>
    ),
  },
  {
    question: 'What does "Roll over unspent" do on a budget line?',
    tags: ["rollover", "roll over unspent", "carry", "envelope", "unspent", "budget", "leftover"],
    answer: (
      <>
      <p>
        Turn it on in a category's ⋯ menu (the row then says "Rolls over")
        and whatever you don't spend there in a month
        is added to that category's budget the next month — a $400 grocery
        line with $100 left over gives you $500 to spend the month after,
        and the row shows "+ $100.00 rolled in". Going over doesn't carry a
        debt forward; the carry is never below zero. Turning it on starts
        fresh from the current month rather than reaching back into old
        ones, and Budget alerts and the month-end review count the rolled-in
        amount as part of the budget.
      </p>
      <p>
        Settings → Features → Feature toggles has a master <strong>Rollover
        unspent</strong> switch, on by default. Turn it off and nothing
        carries into a later month — the per-category setting and
        "rolled in" notes disappear from Budget, and every budget and earlier
        month stays exactly as it was. Each category's own tick is
        remembered, so turning the switch back on picks up where you left
        off.
      </p>
      </>
    ),
  },
  {
    question: "How does Vault Spend know a recurring bill was paid?",
    tags: ["recurring", "matched", "paid", "missed", "price change", "merchant", "match", "subscription"],
    answer: (
      <p>
        It looks for a charge dated from a few days before to about ten days
        after the bill's due date whose description contains the bill's
        merchant name — so name the bill the way it appears on your
        statement (a bill called "Water" won't match a charge that only says
        "CITY BILLING"). A matching charge marks the bill paid; a bill with
        no matching charge once that window has passed is flagged as missed;
        and a charge that comes in at a
        different amount after a steady run of identical ones is called out
        as a price change, on the Recurring tab and in your Dashboard To do.
        The cash-flow forecast doesn't count a bill that has already posted.
      </p>
    ),
  },
  {
    question: "How do I reconcile an account against a statement?",
    tags: ["reconcile", "reconciliation", "statement", "ticked", "cleared", "balance", "checking", "savings", "credit card", "loan", "account details", "ending balance", "statement layout", "statement layouts", "saved layouts", "remembered layout"],
    answer: (
      <p>
        On Accounts, click an account's row (or choose Details in its ⋯
        menu), enter the statement's dates and balances under Reconcile with
        a statement, and start. The first time you reconcile an account you
        also enter the balance its statement started from; after that it
        picks up from your last reconciliation. Tick each transaction that
        appears on the statement; the page shows the difference between what
        you've ticked and the statement, and once it reaches $0.00 you can
        finish and Vault Spend records the reconciliation. Ticked rows stay
        marked on the account's page, and a difference that won't close
        usually means a missing, mistyped, or wrongly dated transaction.
        You can also upload the statement itself: choose Upload a statement
        instead of ticking, and Vault Spend checks each line for you. This
        works for bank, card, loan and investment accounts, including share
        counts. The first time you upload a statement from a bank Vault Spend
        has not seen before, it may ask you to click a few examples; it then
        remembers that bank for this profile. You can see those banks under
        Settings → Features → Statements the app knows how to read, and use the Rename
        and Remove buttons there. If you remove one, Vault Spend asks for help
        again with that bank's next statement.
      </p>
    ),
  },
  {
    question: 'What does "Hide amounts" do?',
    tags: ["privacy", "hide amounts", "mask", "blur", "screen", "over the shoulder", "settings", "auto hide"],
    answer: (
      <p>
        The button at the bottom of the sidebar covers every dollar figure in the app with ••••
        until you press it again, so you can open Vault Spend with someone
        next to you. It hides the numbers, not the shapes of charts or what
        a hover tooltip says. In Settings → Display → Privacy you can also have the
        amounts hidden automatically whenever the window isn't in front.
        Hide amounts changes only what is shown on screen. Use password
        protection to encrypt a profile's stored data.
      </p>
    ),
  },
  {
    question: "Are there keyboard shortcuts?",
    tags: ["keyboard", "shortcuts", "command palette", "ctrl+k", "search", "jump", "hotkey"],
    answer: (
      <p>
        <strong>Ctrl+K</strong> opens a command palette: type to jump to any
        tab, account, goal, or transaction, or to run an action like adding
        a transaction. Outside a text box, <strong>N</strong> adds a
        transaction, <strong>/</strong> searches transactions,{" "}
        <strong>?</strong> shows the list, and <strong>Esc</strong> closes a
        dialog or the palette.
      </p>
    ),
  },
  {
    question: "Can I split one transaction across multiple categories?",
    tags: ["split", "transaction", "categories"],
    answer: (
      <p>
        Yes — on the Transactions tab, choose <strong>Split</strong> in a transaction's ⋯ menu
        to divide it into as many category/amount lines as you need, each with an optional
        note. <strong>Edit splits</strong> in the same menu changes them later.
      </p>
    ),
  },
  {
    question: "Does it support credit cards and loans, not just checking/savings?",
    tags: ["credit card", "loan", "debt", "account types", "balance"],
    answer: (
      <p>
        Yes — each account type tracks its balance the way that type
        actually works: a credit card's balance is available credit, a
        loan's is what's still owed, and a checking/savings/investment/other
        account's is a literal balance. For both credit and loan accounts,
        a payment is a <em>plus</em> amount and lowers what you owe; a
        charge or new borrowing is a minus amount and raises it. Both
        account types work this way. When you add one by hand you don't
        type a sign: choose <strong>Payment</strong> or <strong>Charge</strong> in
        the Add transaction dialog.
      </p>
    ),
  },
  {
    question: "How is the cash-flow forecast calculated?",
    tags: ["forecast", "cash flow", "projection", "trend"],
    answer: (
      <p>
        It starts from the cash in your checking and savings accounts and
        places every active bill and paycheck on your Recurring list on the
        day it's due, so a big bill shows up as a dip on its due date. Your
        everyday spending carries on at your recent average (roughly the last
        90 days, leaving out anything already on your Recurring list and
        transfers between your own accounts, so nothing is counted twice). A
        canceled Recurring item is skipped. With nothing active in Recurring,
        it falls back to a smooth trend of your net cash flow instead. On a 6
        or 12 month forecast, everyday spending is only carried for the first
        90 days. After that, only your Recurring bills and paychecks move the
        line, because a recent average can't predict that far ahead.
      </p>
    ),
  },
  {
    question: "Can I exclude a debt from the payoff planner?",
    tags: ["debt", "payoff", "exclude", "snowball", "avalanche", "planner"],
    answer: (
      <p>
        Yes — uncheck "Include" on that debt's row. It's meant for something
        like a credit card you pay off in full every month, which isn't
        really debt to pay down and would otherwise distort the plan.
      </p>
    ),
  },
  {
    question: "Does net worth include my property and valuables?",
    tags: ["net worth", "assets", "property", "valuables", "trend chart"],
    answer: (
      <p>
        Yes — whatever you've entered under Property and valuables (Accounts
        tab) is included in the current net worth figure everywhere it's
        shown. Property and valuables track a current value. The Dashboard's
        net worth trend does not include property and valuables. Editing a
        current value does not change past points on that chart.
      </p>
    ),
  },
  {
    question: "How does a watch tile on the Dashboard count spending?",
    tags: ["dashboard", "watch", "watchlist", "category", "tag", "store", "saved filter", "usual month", "pin"],
    answer: (
      <p>
        It adds up money going out this month so far: refunds and money
        moved between your own accounts are left out, while transactions
        marked Exclude from budget still count. The usual month is the
        average of the last 3 full months you have transactions for; with
        none yet, the tile says so. A month with no transactions at all,
        say one you haven't imported, is left out rather than counted as
        $0. A category counts like Budget, with
        each line of a split transaction under its own category, so the
        transactions it links to may not add up to the tile when splits are
        involved. A store matches any transaction whose description
        contains the name you typed, the same as the Transactions search
        box. Renaming a category keeps its tile. If a watched category,
        tag or saved filter is deleted, its tile says so and offers to
        remove itself.
      </p>
    ),
  },
  {
    question: "Can I save my own Dashboard layout?",
    tags: ["dashboard", "layout", "save layout", "custom layout", "named layout", "preset", "customize", "delete layout"],
    answer: (
      <p>
        Yes — choose <strong>Customize</strong> from the Layout menu
        and change the layout (pin/unpin widgets, drag a card by its grip or use its arrows to reorder, pick a card's size, or
        "+ Add widget" to pin a specific account/goal/investment
        account) until the Layout menu shows "Custom (unsaved)," then
        click <strong>"+ Save as"</strong> and give it a name. It's saved
        right alongside the built-in Default/Bills Focus/Investor Focus
        presets — pick it from the same menu any time to switch back,
        or select it and click <strong>"Delete"</strong> to remove it.
        A saved layout keeps the card sizes too. Saving under a name you've already used replaces that layout
        rather than creating a second copy.
      </p>
    ),
  },
  {
    question: "How do automatic backups work, and can I restore one?",
    tags: ["backup", "restore", "automatic", "data safety", "second copy", "onedrive", "dropbox", "usb", "another folder"],
    answer: (
      <p>
        Vault Spend backs up your data file automatically once a day when
        you open it, keeping the most recent 5 and deleting older ones (Settings → Data — also has a
        manual "Back up now"). Restoring one first backs up your current
        data (so restoring is itself reversible), then loads the restored
        data immediately — no restart needed. Under Settings → Data → Second copy you can also
        choose a <strong>second folder</strong> — one that syncs to OneDrive
        or Dropbox, or a USB drive, and that already exists (Vault Spend won't
        create one from a typed path) — and every backup is copied there too,
        so one failed disk can't take your data and its backups together. The
        second folder keeps the newest 5 copies of each profile, so profiles can share it. If
        that folder isn't reachable, the main backup still happens and
        you're told the copy didn't.
      </p>
    ),
  },
  {
    question: "Can I change how Vault Spend looks?",
    tags: ["appearance", "theme", "dark mode", "light mode", "default", "futuristic", "transparent", "glass", "retro", "style", "color", "accent", "glow", "neon", "motion", "animation"],
    answer: (
      <p>
        Yes — Settings → Display → Appearance has a Light, Dark or
        System switch (also at the bottom of the sidebar) plus three visual styles, each shown
        as a picture you click:{" "}
        <strong>Default</strong> (a frosted-glass look with a translucent,
        blurred sidebar and cards), <strong>Futuristic</strong> (a neon
        style on deep navy with its own type and sidebar icons; pick its
        accent color, Ion Cyan, Rebel Pink, or Ultraviolet, and turn its glow
        up or down with Neon intensity), and{" "}
        <strong>Retro</strong> (gray raised and sunken controls, square
        corners, and navy selection; its Dark mode is a modern adaptation of
        the same look). All three follow the Light/Dark/System toggle. Switching is instant and purely visual —
        nothing about your data changes. <strong>Reduce motion</strong>, in
        the same section, turns off sliding and fading effects in every
        style.
      </p>
    ),
  },
  {
    question: "Can I move my data file to a different folder?",
    tags: ["move", "relocate", "data file", "folder", "location"],
    answer: (
      <p>
        Yes — "Move data file" under Settings → Data copies your live
        database to a new folder you pick and starts using it right away.
        The old file is left behind untouched, in case you want it back.
      </p>
    ),
  },
  {
    question: "Can Vault Spend track spending for multiple people?",
    tags: ["family", "family members", "profiles", "household", "multiple people", "multi-user", "shared"],
    answer: (
      <>
        <p>Two different ways, depending on what you actually want:</p>
        <ul>
          <li>
            <strong>Family members</strong> — tag any account, transaction,
            goal, asset, or recurring item with who it belongs to, then
            filter down to just one person wherever a member filter appears.
            Everyone still shares the same file and sees the same data;
            it's attribution, not separation. Manage them with "Manage family
            members" in the ⋯ More actions menu on the Transactions tab.
          </li>
          <li>
            <strong>Profiles</strong> — completely separate, independent
            data files, one per person, with nothing shared between them.
            Switch profiles from the indicator in the sidebar, or manage
            them fully (create, rename, delete) from Settings → Profiles & security.
          </li>
        </ul>
        <p>
          Use family members for one combined household view with
          who-spent-what attribution. Use profiles for genuinely separate
          finances under one install — roommates, or keeping a side
          business apart from personal spending, for example.
        </p>
      </>
    ),
  },
  {
    question: "Can holding prices update automatically?",
    tags: [
      "investments",
      "stocks",
      "live prices",
      "alpha vantage",
      "finnhub",
      "twelve data",
      "api key",
      "auto-fill",
      "refresh",
    ],
    answer: (
      <p>
        Optionally — off by default, so nothing changes unless you turn it
        on. In Settings, pick a provider (Alpha Vantage, Finnhub, or Twelve
        Data) and add its free API key to enable it: new holdings can
        auto-fill their price by symbol, and existing ones refresh
        automatically when the app opens and every 2 hours it stays open
        (one request per distinct symbol you hold, not per holding). Turn
        it off any time and prices go back to fully manual. Alpha Vantage's
        free tier is capped at 25 requests/day, which comfortably covers
        casual use; Twelve Data's free tier raises that to 800 requests/day
        for a larger portfolio; Finnhub's free tier allows 60
        requests/minute instead, so there's no daily limit to track at all.
      </p>
    ),
  },
  {
    question: "Can I ask questions about my spending in plain English?",
    tags: ["ask the vault", "question", "search", "natural language", "query", "dashboard", "re-check", "recheck", "double-check", "double check", "ask again", "still up to date"],
    answer: (
      <p>
        Yes — the "Ask the Vault" box at the top of the Dashboard answers
        questions like "how much did I spend on dining out in July" or
        "what's my net worth" directly from your own data, with no internet
        connection or account required. For spending it can total a
        category, account or store ("how much did I spend at Meijer and
        Target last month"), leave things out ("groceries last month without
        Costco"), rank your biggest categories or purchases, and compare two
        periods. It also handles several categories or family members,
        spending by month or family member, averages per purchase or per
        recorded month, and comparisons to the same days last month or year.
        For example: "spending by month this year" or "average purchase on
        groceries last month." A monthly average uses only completed months
        with enough recording evidence. Its month labels are estimates from
        recorded activity: a quiet account can look like a missing import.
        A comparison with unequal numbers of days shows dollars without a
        percentage. It tells you what it understood and shows the purchases
        behind a total. It matches a set of question shapes rather than truly
        understanding free-form English, so it works best one question at a
        time, using the category, account or store names you see elsewhere in
        the app. I can correct small typing mistakes and show how I read them.
        If a name is unclear, I’ll ask you to choose. Before it shows an answer
        it double-checks it, and you may briefly see &quot;Checking that this
        is still up to date…&quot;. If your transactions or details change in
        the meantime, the old answer is removed and you see &quot;Your details
        changed&quot; with an Ask again button, so an old number is never
        shown as current. Click "Tips &amp; examples" on the box
        itself for a few questions to try; the rest of what it
        understands is described in the entries below.
      </p>
    ),
  },
  {
    question: "What if I spent less on one category?",
    tags: ["ask the vault", "what if", "spend less", "spending less", "cut", "save", "category", "one-time", "monthly"],
    answer: (
      <>
        <p>On the Dashboard, try <q>What if I cut Groceries by $50 a month?</q> Name one category, an amount in dollars or a percent, whether it is every month or just once, and the dates.
          If you leave out how often or the dates, you choose them. Wording such as <q>Help me save $50 on Groceries each month</q> works the same way.</p>
        <p>You review the dates and your usual spending in that category before any result is shown. The result is an illustration of spending that much less. It is not advice, and it never changes your budget or your accounts.
          Editing the question, a new day, locking or switching profiles closes it, and you ask again.</p>
      </>
    ),
  },
  {
    question: "Where can I save money?",
    tags: ["ask the vault", "save money", "cut back", "overspending", "spend less", "over budget", "biggest spending"],
    answer: (
      <>
        <p>On the Dashboard, ask <q>Where can I save money?</q> or <q>What can I cut back on?</q> Ask the Vault lists what is <strong>over budget this month</strong>,
          what was <strong>higher than usual</strong> last month compared with the three months before, and your <strong>biggest flexible spending</strong> over the last three full months.</p>
        <p>Categories in the Fixed and Income budget groups are left out. Each flexible category has a <strong>Try a what-if</strong> button that puts a question in the box, starting at about a tenth of a usual month; change the amount before you ask.
          These are facts from your own records, not advice, and nothing is changed.</p>
      </>
    ),
  },
  {
    question: "How can I preview cuts to meet a savings target?",
    tags: ["ask the vault", "savings target", "cut back", "what if", "monthly floor", "maximum cut", "shortfall", "baseline"],
    answer: (
      <>
        <p>On the Dashboard, try <q>Where can I cut back to save $200 a month?</q> or <q>Save $200 in total this year</q>.
          Choose whether your target is per month or a total over dates, then choose up to 20 categories you are willing to reduce.
          Set a <strong>monthly floor</strong>, the spending you want to keep, and a <strong>maximum cut</strong> in dollars per month or percent for every category.
          The app does not decide which obligations are safe to cut.</p>
        <p>Review the three full calendar months before this month. Only months with enough recording evidence enter the usual-month average.
          With short history, explicitly choose the available months or enter your own usual month. With no usable history, enter your own usual month or remove the category.
          A quiet account can resemble a missed import; these labels cannot certify that every import is present.</p>
        <p>Choose dates of up to 12 months. For <q>this year</q>, choose the remaining year or a full-year what-if, which includes months already past.
          If your dates include part months, choose daily proration or only whole months. Check every category, limit and history choice before confirming.</p>
        <p>The preview spreads cuts in proportion to the capacity you allowed. It shows the achievable amount, maximum and any <strong>shortfall</strong>.
          Monthly equivalents and limits may be rounded; use the allocated amounts in the displayed target unit, rather than multiplying rounded monthly figures.</p>
        <p>Nothing is applied to your budget or bank account, and no investment growth is included. Editing, refreshing data, locking or switching profiles retires the preview.
          Questions and choices are not saved as a history or sent to an AI service.</p>
      </>
    ),
  },
  {
    question: "What could extra money in an investment account add by my retirement month?",
    tags: ["ask the vault", "retirement", "investment", "extra money", "extra deposit", "roth ira", "401k", "brokerage", "what if", "no growth", "return", "inflation", "today's dollars"],
    answer: (
      <>
        <p>On the Dashboard, try <q>Extra $50 a month into Roth IRA until January 2056</q>, using the name of one of your own investment accounts.
          The app looks at one investment account at a time. Tell it an extra amount, whether it is added every month or just once, and your retirement month.
          If you leave one of these out, it asks you to choose; the plan's saved month is offered only as a button you can press, never picked for you.</p>
        <p>You then see the account's recorded value, the amount you add now, and the return in your saved plan, and you confirm them once.
          If your plan has no saved return, you can still see the exact extra deposits and a no-growth balance, and you can type a return of your own.
          Choosing <strong>Change the details</strong> asks again for the account, the extra amount, how often and the retirement month.
          If the numbers would be too large to show exactly, you see <strong>A few details need attention</strong> and nothing is calculated.
          Choose <strong>Change the details</strong>, then choose a nearer retirement month or a smaller return, and confirm again.</p>
        <p>The result shows an <strong>Illustrative balance</strong> at your retirement month, <strong>Without the extra</strong> and <strong>With the extra</strong>,
          under <strong>No investment growth</strong> and <strong>Using your confirmed plan return</strong>. Balances are rounded, and the exact extra deposits are shown to the cent.
          <strong>Explore other returns</strong> lets you try a lower and a higher return you choose yourself. You can also show amounts in today's dollars, using the yearly inflation you confirm.</p>
        <p>These are illustrations, not a prediction: real results could be lower than both figures or higher than both.
          They leave out taxes, fees, an employer match, contribution limits and any advice about what to do.
          Nothing is saved or changed in your accounts, plan or budget, and your question is not kept.
          Changing a related plan, holding, price or account, a new day, locking, switching profiles or editing the question closes the result, and you ask again to see current numbers.</p>
      </>
    ),
  },
];

const SYNC_TAGS = ["sync", "sync your phone and computer", "phone", "mobile", "desktop", "computer", "pair", "pairing", "qr", "code", "wifi", "wi-fi", "approve"];

/** Static, in-app version of the project README — no backend calls, just
 * the same tour/instructions/FAQ so a user never has to leave the app (or
 * find a separate file) to look something up. Keep this in sync with
 * README.md when a feature changes.
 *
 * The search box at the top filters every section on the page at once —
 * see `HelpEntry`/`matchesQuery` above — rather than being scoped to just
 * the FAQ, since this page keeps growing a section at a time as new
 * features ship. */
export function HelpView({ focusTab = null }: { focusTab?: Tab | null }) {
  const [query, setQuery] = useState("");
  // Sections, topics and FAQ questions the person opened by hand (or the page section a ? button
  // asked for), each by its own key. While searching, everything that matches is open instead.
  const [openKeys, setOpenKeys] = useState<Set<string>>(() => new Set(focusTab ? [`tab:${focusTab}`] : []));

  useEffect(() => {
    if (!focusTab) return;
    const key = `tab:${focusTab}`;
    setOpenKeys((open) => (open.has(key) ? open : new Set(open).add(key)));
    document.getElementById(`help-${focusTab}`)?.scrollIntoView({ block: "start" });
  }, [focusTab]);

  const searching = query.trim() !== "";
  const gettingStartedVisible = matchesQuery(GETTING_STARTED.tags, query);
  const tabHelpVisible = TAB_HELP.filter((h) => tabHelpMatches(h, query));
  const syncVisible = matchesQuery(SYNC_TAGS, query);
  const importingVisible = matchesQuery(IMPORTING_ENTRY.tags, query);
  const bulkSetupVisible = matchesQuery(BULK_SETUP_ENTRY.tags, query);
  const exportVisible = EXPORT_ENTRIES.filter((e) => matchesQuery(e.tags, query));
  const reportIssueVisible = matchesQuery(REPORT_ISSUE_TAGS, query);
  const faqVisible = FAQ_ENTRIES.filter((e) => !(e.computerOnly && isPhone())).filter((e) => matchesQuery(e.tags, query) || e.question.toLowerCase().includes(query.trim().toLowerCase()));

  const nothingMatched =
    searching &&
    !gettingStartedVisible &&
    !syncVisible &&
    tabHelpVisible.length === 0 &&
    !importingVisible &&
    !bulkSetupVisible &&
    exportVisible.length === 0 &&
    faqVisible.length === 0 &&
    !reportIssueVisible;

  function setOpen(key: string, open: boolean) {
    setOpenKeys((current) => {
      if (current.has(key) === open) return current;
      const next = new Set(current);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /** `open` and `onToggle` for one foldable piece: open while searching, otherwise as the person left it. */
  const fold = (key: string) => ({
    open: searching || openKeys.has(key),
    onToggle: (e: SyntheticEvent<HTMLDetailsElement>) => {
      if (!searching) setOpen(key, e.currentTarget.open);
    },
  });

  return (
    <div className="reports-view help-view">
      <div className="page-top">
        <div>
          <h1 className="view-title">Help</h1>
          <p className="view-sub">Search across every topic below, or just browse.</p>
        </div>
      </div>
      <input
        type="search"
        className="help-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the help page… (e.g. backup, profiles, duplicate)"
      />

      {nothingMatched && (
        <div className="card">
          <p className="modal-message-secondary">No results for "{query}" — try a different word.</p>
        </div>
      )}

      {(reportIssueVisible || nothingMatched) && <ReportIssueCard />}

      {gettingStartedVisible && (
        <details className="card help-topic" {...fold("getting-started")}>
          <summary className="reports-section-title">Getting started</summary>
          {GETTING_STARTED.node}
        </details>
      )}

      {syncVisible && (
        <details className="card help-topic" data-sync-help {...fold("sync")}>
          <summary className="reports-section-title">Sync your phone and computer</summary>
          <SyncHelpSteps />
        </details>
      )}

      {tabHelpVisible.length > 0 && (
        <div className="card">
          <h2 className="reports-section-title">Help for each page</h2>
          <p className="modal-message-secondary">Open a page's section here, or press the ? beside any page's title.</p>
          <div className="help-tab-list">
            {tabHelpVisible.map((help) => (
              <details key={help.tab} id={`help-${help.tab}`} className="help-tab" {...fold(`tab:${help.tab}`)}>
                <summary>{help.title}</summary>
                <div className="help-tab-body">
                  <p className="help-tab-summary">{help.summary}</p>
                  {help.howTo.map((h) => (
                    <div key={h.question} className="help-howto">
                      <h3>{h.question}</h3>
                      <ol>
                        {h.steps.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  ))}
                  {help.more && help.more.length > 0 && (
                    <div className="help-tab-more">
                      <h3>Also on this page</h3>
                      <ul>
                        {help.more.map((item, i) => (
                          <li key={i}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        </div>
      )}

      {importingVisible && (
        <details className="card help-topic" {...fold("importing")}>
          <summary className="reports-section-title">Importing transactions</summary>
          {IMPORTING_ENTRY.node}
        </details>
      )}

      {bulkSetupVisible && !isPhone() && (
        <details className="card help-topic" {...fold("bulk-setup")}>
          <summary className="reports-section-title">Bulk setup-data import/export</summary>
          {BULK_SETUP_ENTRY.node}
        </details>
      )}

      {exportVisible.length > 0 && (
        <details className="card help-topic" {...fold("exporting")}>
          <summary className="reports-section-title">Exporting your data</summary>
          <ul>
            {exportVisible.map((e, i) => (
              <Fragment key={i}>{e.node}</Fragment>
            ))}
          </ul>
        </details>
      )}

      {faqVisible.length > 0 && (
        <div className="card">
          <h2 className="reports-section-title">FAQ</h2>
          {faqVisible.map((entry) => (
            <details key={entry.question} className="help-faq-entry" {...fold(`faq:${entry.question}`)}>
              <summary>
                <h3>{entry.question}</h3>
              </summary>
              {(isPhone() && entry.phoneAnswer) || entry.answer}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
