# Vault Spend Legal Notice and Disclaimer

**Version:** 2026-12-30
**What changed:** Explained that receipts you attach are stored inside your profile, and that only the 5 most recent backups are kept.

---

## SUMMARY

This summary explains the most important points in everyday language. The full notice below provides additional details.

- Vault Spend is free, open-source software licensed under the MIT License.
- Vault Spend is provided **"as is"**, without warranties or guarantees.
- Your main financial data is stored locally on your computer. If you enable mobile snapshots, approved phones can save copies over your private local network. A browser's copy is read-only. The phone app keeps a full copy and can change your computer's data only if you allow changes from that phone. Vault Spend does not operate an online user account system or maintain a cloud copy of your financial database.
- Vault Spend may make limited internet requests for updates, fonts, or optional investment-price features. These are explained below.
- Financial calculations, projections, budgets, reports, debt payoff estimates, and similar information are estimates only. They are not financial, investment, tax, accounting, or legal advice.
- You are responsible for maintaining backups of your data and protecting your passwords, recovery codes, API keys, exported files, computer and any phone with saved copies.
- Receipts and documents you attach are stored inside your profile and included in its backups and full copies, though not in CSV exports. A copy you save yourself is not password protected. Vault Spend keeps only the 5 most recent backups and deletes older ones.
- Vault Spend does not maintain your password, encryption key, or a master recovery key. If you lose your password and all valid recovery codes, Vault Spend has no built-in mechanism to restore access to an encrypted profile.
- Vault Spend is an independent project. It is not affiliated with or endorsed by any bank, broker, financial institution, investment company, or third-party data provider.
- Third-party services operate under their own terms, privacy policies, availability, and limitations.
- Nothing in this notice changes or restricts rights granted to you under the MIT License.

---

# FULL NOTICE

## 1. About Vault Spend

Vault Spend ("Vault Spend" or "the app") is a personal budgeting, financial tracking, and financial planning application for computers.

Vault Spend is developed and distributed as an open-source software project.

The Vault Spend source code is licensed under the **MIT License**, Copyright (c) 2026 OneTrueAsian.

A copy of the MIT License is included with the software and is available in the project's source-code repository.

The MIT License governs your rights to use, copy, modify, merge, publish, distribute, sublicense, and otherwise use the Vault Spend software and source code.

This Legal Notice provides additional information about:

- privacy;
- local data storage;
- security;
- financial calculations;
- third-party services;
- software limitations;
- warranties;
- liability; and
- other important considerations when using Vault Spend.

Nothing in this notice limits, replaces, or reduces rights granted to you under the MIT License or another applicable open-source license.

---

## 2. Local Data Storage and Privacy

Vault Spend is designed as a local-first application.

Your transactions, accounts, budgets, balances, settings, and other profile information are stored in files on your own computer, generally using one database file for each profile.

Vault Spend does not operate a user account system.

Vault Spend does not automatically upload your financial database to the Vault Spend project.

Vault Spend does not sell your financial information.

### Optional Local Mobile Snapshots

If you enable mobile snapshots, the app runs a local HTTPS connection on your chosen private network interface. You approve each phone and the profiles it may read. Approved phone browsers receive limited, read-only financial snapshots directly from your computer. The Vault Spend phone app instead keeps a full copy of the profiles you approve. It can change your computer's data only if you allow changes from that phone, and those changes travel over your local network when it syncs. Vault Spend does not encrypt the phone's copy of a profile that has no password. This feature uses no hosted viewer, financial cloud storage or internet relay. The phone viewer's files and fonts are supplied locally.

The browser remembers access and stores encrypted snapshots with its encryption keys. This does not add a separate phone password: someone using your unlocked phone may be able to view the saved data. Copies show their saved time and can remain readable while the computer is unavailable. Browser storage cleanup may remove them. A refresh requires the desktop app to be running with the requested profile active and unlocked.

Setup includes installing and trusting this installation's certificate authority on the phone. Verify the actual public certificate against the computer, or transfer it through a trusted direct method, before trusting it. This grants the authority permission to sign certificates; it is not a phone password. The temporary HTTP setup page serves only a public certificate and instructions, never finances or pairing credentials. Do not bypass certificate warnings. Remove this certificate separately in phone Settings when you stop using the feature.

Disabling access or revoking a phone or profile blocks future downloads; it cannot erase existing offline copies. Locking a desktop profile prevents refresh until it is unlocked. Changing a profile password does not revoke an independently approved phone. Use the phone's Forget this phone action to remove its saved copies, keys and remembered access; if used offline, also revoke the phone on the desktop. Removing browser data does not remove the installed certificate. Resetting mobile trust revokes all phones and requires new certificate trust and pairing.

### External Network Requests

In the current version of Vault Spend, the application is designed to make external network requests only for limited features described below.

### a. Fonts

If Vault Spend loads fonts from Google Fonts, your computer may contact:

- `fonts.googleapis.com`
- `fonts.gstatic.com`

Google may receive technical information associated with those requests, including your IP address and other standard network-request information.

Google's own privacy policies govern its handling of that information.

Future versions of Vault Spend may bundle fonts directly with the application, in which case these requests may no longer occur.

### b. Update Checks

When Vault Spend starts, the application may contact GitHub through `api.github.com` to determine whether a newer version is available.

GitHub may receive technical information associated with that request, including your IP address.

If you choose to download an update, the update or installer may also be downloaded from GitHub.

GitHub's own terms and privacy policies apply to its services.

### c. Live Investment Prices

Vault Spend may provide optional investment-price features.

These features operate only if you enable them and configure a supported third-party provider.

Depending on the provider you select, Vault Spend may send:

- the ticker symbols or investment symbols you request;
- your provider API key; and
- technical information needed to make the request.

Supported providers may include:

- Alpha Vantage;
- Finnhub;
- StockData.org; and
- Twelve Data.

Each provider operates independently and is governed by its own terms, privacy policies, rate limits, pricing, and data-use rules.

### Financial Data Not Sent Through These Requests

Vault Spend is designed not to send the following information to these services as part of the requests described above:

- transaction history;
- account balances;
- account names;
- budget information;
- spending categories;
- profile databases;
- passwords; or
- recovery codes.

### Information You Voluntarily Share

If you voluntarily contact the Vault Spend project or submit information through services such as GitHub, that information is separate from the local data stored by the application.

For example, you may choose to submit:

- bug reports;
- screenshots;
- diagnostic information;
- database samples;
- feature requests; or
- other information.

Review any material before submitting it.

Do not include passwords, recovery codes, API keys, account numbers, financial records, or other sensitive information unless you intentionally choose to disclose it.

Information submitted through GitHub is also subject to GitHub's own terms and privacy policies.

---

## 3. Financial Calculations and Estimates

Vault Spend provides tools for budgeting, tracking, forecasting, reporting, and financial calculations.

These may include:

- balances;
- spending totals;
- budgets;
- reports;
- savings projections;
- debt payoff calculations;
- debt-payment schedules;
- retirement-related projections;
- Roth-style projections;
- 529-style projections;
- investment-growth projections; and
- other financial estimates.

All such calculations are estimates.

They may depend on:

- information you enter;
- information you import;
- assumptions you select;
- third-party market or pricing data;
- formulas used by Vault Spend; and
- the software operating as intended.

Results may be incomplete, inaccurate, outdated, or affected by:

- incorrect data;
- software bugs;
- incomplete imports;
- changing interest rates;
- taxes;
- fees;
- inflation;
- market conditions;
- changing laws or regulations; or
- other factors.

Important financial information should be independently verified before you rely on it.

---

## 4. No Financial, Investment, Tax, Accounting, or Legal Advice

Vault Spend is a software tool.

It does not provide professional advice.

Information, estimates, calculations, projections, reports, charts, or other outputs from Vault Spend are not:

- financial advice;
- investment advice;
- tax advice;
- accounting advice;
- legal advice; or
- individualized professional recommendations.

Vault Spend does not act as your:

- investment adviser;
- fiduciary;
- broker;
- financial planner;
- bank;
- credit union;
- accountant;
- tax preparer; or
- attorney.

Past or current investment prices and performance do not guarantee future results.

You are responsible for evaluating your own financial circumstances and decisions.

Where appropriate, consult a qualified financial, investment, tax, accounting, or legal professional.

---

## 5. Backups and Data Loss

Vault Spend may include features that help you create:

- local backups;
- backup copies;
- exports; or
- secondary backup locations.

These tools do not guarantee that your data will always be recoverable.

A backup may be:

- incomplete;
- damaged;
- corrupted;
- overwritten;
- deleted;
- inaccessible; or
- incompatible with a future software version.

You are responsible for maintaining appropriate backups of important information.

Important data should generally be kept in more than one secure location.

Vault Spend keeps only the 5 most recent backups in a profile's backups folder and deletes older ones. Receipts and documents you attach to transactions are stored inside the profile, so they are part of its backups and full copies, though not of CSV exports. They are protected when the profile is protected. A copy you save to a folder yourself is an ordinary file that anyone with access to it can read. Receipts of a deleted transaction are removed when the profile is opened a day or more after the deletion, although older backups may still contain them.

The Vault Spend project does not maintain a cloud copy of your financial database that can be restored for you.

---

## 6. Passwords, Encryption, and Recovery Codes

Vault Spend may allow you to protect a profile using encryption.

The Vault Spend project does not maintain your:

- password;
- encryption key; or
- universal master recovery key.

If you lose your password and all valid recovery codes, Vault Spend has no built-in mechanism that allows the project to restore access to the encrypted profile.

You are responsible for keeping passwords and recovery codes secure and accessible to you.

Do not store your only recovery information in a location that depends on access to the encrypted Vault Spend profile itself.

No encryption or security system can be guaranteed to be completely free of defects, vulnerabilities, or future attacks.

Vault Spend does not guarantee that encrypted data will be impossible for every person, device, or technology to access under every circumstance.

---

## 7. Imported Financial Data

Vault Spend may allow information to be imported from files such as:

- CSV;
- OFX; and
- QIF.

Imported files may contain information that is:

- incorrect;
- duplicated;
- incomplete;
- malformed;
- outdated; or
- inconsistent.

Vault Spend may also import, interpret, categorize, match, or calculate imported information incorrectly.

Review imported transactions and balances before relying on them.

---

## 8. Exported Files and Vault Spend Packages

Vault Spend may allow you to export financial information, databases, backups, or `.vaultspend` packages.

These files may contain sensitive personal or financial information.

Once an exported file leaves Vault Spend, its security depends on how and where you store, transmit, or share it.

You are responsible for deciding:

- where exported files are stored;
- how they are protected;
- whether they are encrypted;
- who receives them; and
- how they are transmitted.

Avoid sending sensitive financial files through insecure or untrusted channels.

---

## 9. Your Computer and Device Security

Vault Spend cannot protect your data from every threat affecting your computer or operating system.

You are responsible for maintaining reasonable security on the device where Vault Spend is used.

Where appropriate, this may include:

- installing operating-system security updates;
- using malware protection;
- protecting your operating-system account with a strong password;
- using full-disk encryption;
- preventing unauthorized physical access; and
- limiting access to sensitive exports and backups.

If another person or program has sufficient access to your computer, that person or program may also be able to access data stored by Vault Spend.

---

## 10. Third-Party Services

Some Vault Spend features may depend on services operated by third parties.

These may include:

- GitHub;
- Google Fonts;
- market-data or investment-price providers;
- software libraries; and
- other external services.

Third-party services are not operated or controlled by the Vault Spend project.

Their:

- availability;
- security;
- accuracy;
- privacy practices;
- data retention;
- pricing;
- rate limits;
- terms;
- features; and
- continued operation

are outside the project's control.

A third-party service may change, limit, suspend, charge for, or discontinue its service at any time.

Your use of those services may be subject to separate terms, licenses, and privacy policies.

Vault Spend does not guarantee that any third-party service will continue working with the app.

---

## 11. Investment Price Data

Investment prices displayed in Vault Spend may come from third-party services.

These prices may:

- be delayed;
- be incomplete;
- be incorrect;
- differ from prices displayed by an exchange or broker;
- be unavailable;
- reflect stale information; or
- be subject to provider-specific limitations.

Investment-price information displayed in Vault Spend should not be treated as:

- an executable market quote;
- a guarantee of market value;
- a recommendation to buy or sell;
- an investment recommendation; or
- a guarantee of the price at which an asset can actually be bought or sold.

Verify important pricing information independently before making investment decisions.

---

## 12. Software Updates and Installer Warnings

Vault Spend installers may be unsigned or may not yet have established sufficient reputation with Microsoft SmartScreen or another operating-system security service.

As a result, your operating system may display a security warning when Vault Spend is downloaded, installed, or launched.

A security warning does not by itself determine whether software is safe or malicious.

You are responsible for deciding whether to install and run Vault Spend.

For security, obtain Vault Spend only from an official distribution source, such as the project's official GitHub repository or GitHub Releases page.

---

## 13. No Affiliation or Endorsement

Vault Spend is an independent open-source project.

Unless expressly stated otherwise, Vault Spend is not affiliated with, sponsored by, endorsed by, or partnered with any:

- bank;
- broker;
- investment company;
- credit union;
- card issuer;
- payment provider;
- wallet provider;
- financial institution;
- accounting company;
- tax service;
- investment-price provider; or
- other company or organization mentioned in the application.

Company names, service names, product names, logos, trademarks, and other marks belong to their respective owners.

Their appearance in Vault Spend does not imply endorsement, sponsorship, or affiliation.

---

## 14. Open-Source and Third-Party Software

Vault Spend may include or depend on third-party open-source software.

Those components remain subject to their own copyright notices and software licenses.

Nothing in this Legal Notice modifies or restricts rights granted under an applicable open-source license.

Where required, third-party copyright and license notices are included with Vault Spend or in its source-code repository.

---

## 15. Contributions

Community contributions to Vault Spend may be subject to the project's contribution guidelines.

Unless another arrangement is expressly accepted by the project maintainer, contributions intended for inclusion in Vault Spend are expected to be provided under licensing terms compatible with the project's MIT License.

Contributors are responsible for ensuring that they have the right to submit code, documentation, graphics, translations, or other materials they contribute.

More detailed contribution requirements may be provided in the project's `CONTRIBUTING.md` file.

---

## 16. No Warranty

VAULT SPEND IS PROVIDED **"AS IS"** AND WITHOUT WARRANTY OF ANY KIND.

TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, THE VAULT SPEND PROJECT, ITS MAINTAINERS, CONTRIBUTORS, AND COPYRIGHT HOLDERS DISCLAIM WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED, STATUTORY, OR OTHERWISE.

THIS INCLUDES, WITHOUT LIMITATION, WARRANTIES RELATING TO:

- MERCHANTABILITY;
- FITNESS FOR A PARTICULAR PURPOSE;
- ACCURACY;
- RELIABILITY;
- AVAILABILITY;
- SECURITY;
- NON-INFRINGEMENT;
- DATA INTEGRITY; and
- ERROR-FREE OPERATION.

There is no guarantee that:

- Vault Spend will always function correctly;
- calculations will always be accurate;
- bugs will never occur;
- data will never be lost or corrupted;
- backups will always restore successfully;
- encryption or security features will be free of vulnerabilities;
- third-party services will remain available;
- Vault Spend will work with every device or operating-system version; or
- Vault Spend will meet your individual requirements.

The warranty disclaimer in the MIT License also applies independently.

---

## 17. Limitation of Liability

To the maximum extent permitted by applicable law, the Vault Spend project, its maintainers, contributors, and copyright holders are not responsible for losses or damages arising from or related to Vault Spend or its use.

This may include, without limitation:

- lost or corrupted data;
- lost backups;
- incorrect calculations;
- incorrect imported data;
- missed bills or payments;
- overdraft charges;
- penalties or interest;
- investment losses;
- tax consequences;
- loss of profits;
- lost opportunities;
- business interruption;
- disclosure of information contained in exported files;
- loss of access to encrypted information;
- security incidents affecting your own computer; or
- costs associated with restoring or recreating data.

Nothing in this notice is intended to exclude or limit liability where applicable law does not permit that liability to be excluded or limited.

Some jurisdictions may provide rights or remedies that cannot be waived through a software notice or license.

The limitation-of-liability provisions in the MIT License also apply independently.

---

## 18. Software Changes and Discontinuation

Vault Spend may be changed, updated, replaced, suspended, or discontinued at any time.

The project does not promise to:

- continue developing Vault Spend;
- provide technical support;
- maintain every existing feature;
- continue supporting every operating system;
- maintain compatibility with older database versions indefinitely;
- maintain compatibility with every third-party provider; or
- publish future releases.

A feature or third-party integration may be changed or removed without notice.

---

## 19. Changes to This Legal Notice

This Legal Notice may be updated as Vault Spend changes.

Each published version will include a version date.

Where practical, material changes will also include a short explanation of what changed.

Updated notices do not reduce or revoke rights already granted under the MIT License.

Because this document is intended as a legal notice rather than a separate click-through contract, continued use of Vault Spend is not intended to create new license restrictions beyond those imposed by applicable software licenses and law.

---

## 20. Governing Law

Vault Spend is developed and maintained in Michigan, United States.

To the extent that applicable law requires the interpretation of this Legal Notice or matters not otherwise governed by the MIT License, the project intends Michigan law to apply, without regard to Michigan conflict-of-laws principles.

This statement does not override consumer, statutory, or other rights that cannot legally be waived or displaced under applicable local, state, federal, or international law.

Nothing in this section is intended to create a contractual forum-selection obligation where one does not otherwise legally exist.

---

## 21. Contact and Bug Reports

Questions, bug reports, feature requests, or concerns about Vault Spend may be submitted through the project's official GitHub issue tracker:

https://github.com/OneTrueAsian/vault-spend/issues

Before submitting information, remove anything that is not necessary to reproduce the issue, particularly:

- passwords;
- recovery codes;
- API keys;
- account numbers;
- transaction histories;
- financial statements;
- tax information;
- database files; and
- other sensitive personal or financial information.

If diagnostic data is necessary to investigate a problem, create a sanitized example whenever possible.

---

## 22. MIT License

Vault Spend is licensed under the MIT License.

The MIT License remains the primary license governing the software and source code.

Nothing in this Legal Notice changes, restricts, replaces, or revokes rights granted under that license.

If any statement in this notice conflicts with rights expressly granted under the MIT License, the MIT License controls with respect to those software-license rights.
