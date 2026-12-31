# Vault Spend

Vault Spend is a free, open-source desktop budgeting app for Windows and macOS. Track your spending, plan monthly budgets, and see what you own and owe. Your financial data lives on your computer. You can password-protect each profile, and there's no online account, cloud sync, or subscription.

**[Download Vault Spend for Windows or macOS](https://github.com/OneTrueAsian/vault-spend/releases/latest)**

![Vault Spend Dashboard showing net worth, cash, debt, investments, and spending insights](docs/screenshots/dashboard.png)

Screenshots use fictional practice data.

## Get started

1. On the release page, open **Assets**. Run the `x64-setup.exe` installer on Windows. On macOS, open the `.dmg` and drag Vault Spend into Applications. Your computer may ask you to approve the installer or first launch.
2. Open Vault Spend and add an account. Enter transactions by hand or import a CSV, OFX, or QIF file from your bank.
3. Open **Budget** and set a spending target for your first category.

## What you can do

- Compare your spending with your monthly budget, track recurring bills, and save toward goals.
- See your net worth, forecast cash flow, plan debt payoff, and track investments.
- Use **Ask the Vault** to explore questions like “What if I cut Groceries by $50 a month?”
- Attach receipts and documents (JPG, PNG or PDF) to transactions.
- Keep separate profiles. Vault Spend backs up once a day and keeps the 5 most recent backups.

### Budget

![Vault Spend Budget showing planned and actual spending by category](docs/screenshots/budget.png)

### Cash Flow

![Vault Spend Cash Flow showing six months of spending and a 30-day balance forecast](docs/screenshots/cash-flow.png)

## Receipts

Attach a file while adding a transaction by hand, or choose **Receipts** from a transaction’s **⋯** menu to add, view, save a copy of, or remove a file. A PDF can be up to 10 MB, a photo up to 40 MB (large photos are made smaller) and a profile can hold 250 MB. Receipts are stored inside your profile, so backups and full copies include them; CSV exports don’t. A copy you save yourself is not password protected. Receipts of a deleted transaction are removed when the profile is opened a day or more after the deletion, and they are not sent to phones.

## Matching what you added by hand

If you add a purchase before your bank lists it, the import review marks the bank row **Looks like one you added** when the account and amount are the same and the dates are within 7 days. **Same purchase** keeps one transaction, with the bank’s date and description and your category, note, tags, splits and receipts. **Keep both** imports the row as a new transaction. Only transactions added by hand, or imported while still pending, from this version on are suggested, and imports done on a phone don’t suggest matches.

## Optional phone access

Save a read-only snapshot in your phone's browser for offline viewing. To set it up, open **Settings → Mobile snapshots** on your computer. The app's Help walks you through pairing and explains what's saved on the phone.

## Learn more

Open **Help** in Vault Spend for walkthroughs and troubleshooting, or select the **?** beside a page title to jump to its guide.

[Privacy and legal notice](docs/LEGAL-NOTICE.md) · [Build from source](docs/BUILDING.md) · [Architecture](Architecture.md) · [Report a security issue](SECURITY.md)
