// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HelpView, TAB_HELP } from "./HelpView";
import { NAV_ITEMS, PINNED_NAV_ITEMS } from "./shared/native/appTypes";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("HelpView", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root.render(<HelpView />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("tells people where to see completed account moves", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "move transactions to another account");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Account move history");
  });

  it("explains how to reorder Dashboard cards by grip, arrows, narrow list and keyboard", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "reorder cards");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("How do I change which cards the Dashboard shows?");
    expect(text).toContain("grip");
    expect(text).toContain("up and down arrows");
    expect(text).toContain("To top");
    expect(text).toContain("Move before");
    expect(text).toContain("Space to pick up");
    expect(text).toContain("Esc to cancel");
    expect(text).not.toContain("drag them to reorder");
    expect(text).not.toContain("drag to reorder");
  });

  it("explains the Reports cards on the Dashboard: adding them, Summary and Full detail, Open full report", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "put a report on the Dashboard");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("How do I put a report on the Dashboard?");
    for (const label of ["Income, spending and savings rate", "Where income went", "Categories by month", "Daily spending", "Spending by person, over a period", "Spending by tag", "Savings rate", "Year by year", "Net worth by person", "Compare your income", "Compare your debt"]) {
      expect(text, label).toContain(label);
    }
    expect(text).toContain("Full detail");
    expect(text).toContain("Open full report");
    expect(text).toContain("Back to Dashboard");
    expect(text).toContain("Net worth by person opens Reports' Tags and people");
    expect(text).not.toContain("Net worth by member");
  });

  it("describes current property values without promising historical valuations", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "property and valuables");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("track a current value");
    expect(text).toContain("does not include property and valuables");
    expect(text).not.toContain("past points on that chart apply today's value");
  });

  it("explains the heatmap's single Tab stop and day-navigation keys", () => {
    const reports = container.querySelector("#help-reports")!.textContent ?? "";
    expect(reports).toContain("Tab once");
    expect(reports).toContain("arrow keys");
    expect(reports).toContain("Home and End");
    expect(reports).not.toContain("move to it with Tab");
  });

  it("names the Add button of the holdings import the way it reads on screen (it carries the count)", () => {
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Add 3 holdings");
    expect(text).not.toContain("click Add holdings");
  });

  it("names the portfolio value chart the way its card is titled on Investments", () => {
    const investments = (container.querySelector("#help-investments")!.textContent ?? "").replace(/\s+/g, " ");
    expect(investments).toContain("Portfolio value over time");
    expect(investments).not.toContain("history chart");
  });

  it("names the account page chart the way its card is titled", () => {
    const accounts = (container.querySelector("#help-accounts")!.textContent ?? "").replace(/\s+/g, " ");
    expect(accounts).toContain("Balance over the last year");
    expect(accounts).toContain("Available credit over the last year");
    expect(accounts).toContain("Amount owed over the last year");
    expect(accounts).not.toContain("balance-history chart");
  });

  const helpText = () => (container.textContent ?? "").replace(/\s+/g, " ");

  it("explains how to update Vault Spend using the buttons the update banner shows", () => {
    const text = helpText();
    expect(text).toContain("How do I update Vault Spend?");
    for (const button of ["Check signed update", "Download update", "Open verified installer", "Cancel update", "View release"]) expect(text).toContain(button);
    expect(text).toContain("checks that the installer really comes from Vault Spend");
  });

  // VS-66: Smart App Control blocks the unsigned installer with no "Run anyway"; Help says so in plain words.
  it("explains the Smart App Control block and how it differs from SmartScreen", () => {
    const text = helpText();
    expect(text).toContain('Windows says "An Application Control policy has blocked this file"');
    for (const part of ["Smart App Control", "can't be installed on a computer with Smart App Control on", "Windows Security → App & browser control → Smart App Control", "reinstalling Windows", "More info", "Run anyway"]) expect(text).toContain(part);
  });

  it("says reconciling works for investment accounts and where the saved statement layouts are managed", () => {
    const text = helpText();
    expect(text).toContain("investment accounts, including share counts");
    expect(text).toContain("Statements the app knows how to read");
    expect(text).toContain("Rename");
  });

  it("says statements are read on your computer", () => {
    expect(helpText()).toContain("Statements are read on your computer");
  });

  it("says what Ask the Vault does while it double-checks an answer and when your details change", () => {
    const text = helpText();
    expect(text).toContain("Checking that this is still up to date");
    expect(text).toContain("Your details changed");
    expect(text).toContain("Ask again");
  });

  it("names the Settings group in every Settings path (the card may follow), so each one leads somewhere real", () => {
    const text = helpText();
    const groups = ["Display", "Profiles & security", "Data", "Features", "About"];
    const paths = [...text.matchAll(/Settings → [^.;)]{0,60}/g)].map((m) => m[0]);
    expect(paths.length).toBeGreaterThan(8);
    const bad = paths.filter((path) => !groups.some((g) => path.startsWith(`Settings → ${g}`)));
    expect(bad).toEqual([]);
  });

  it("uses the actual setup-template section name for goals", () => {
    const topics = Array.from(container.querySelectorAll("details.help-topic"));
    const setup = topics.find(el => el.querySelector("summary")?.textContent === "Bulk setup-data import/export")!;
    expect((setup.textContent ?? "").replace(/\s+/g, " ")).toContain("Buckets (your goals)");
  });

  it("describes the current local fonts without claiming a Google Fonts request at startup", () => {
    const answer = Array.from(container.querySelectorAll("details.help-faq-entry")).find(el =>
      el.querySelector("summary")?.textContent === "Is my data private?")!;
    expect((answer.textContent ?? "").replace(/\s+/g, " ")).toContain("Text uses local fonts.");
    expect(answer.textContent).not.toContain("loads its typefaces from Google Fonts");
    expect(answer.textContent).toContain("checks GitHub");
  });

  it("explains automatic goal contributions without placeholder plurals", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Auto-contribute monthly");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("which goals received it");
    expect(text).not.toContain("goal(s)");
  });

  it("finds savings-target preview guidance, explicit constraints, history choices and no-write limitations", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "savings target");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("How can I preview cuts to meet a savings target?");
    expect(text).toContain("Where can I cut back to save $200 a month?");
    expect(text).toContain("monthly floor"); expect(text).toContain("maximum cut"); expect(text).toContain("shortfall");
    expect(text).toContain("three full calendar months"); expect(text).toContain("own usual month");
    expect(text).toContain("remaining year"); expect(text).toContain("full-year what-if");
    expect(text).toContain("Nothing is applied to your budget"); expect(text).toContain("locking or switching profiles");
  });

  it("explains extra money into an investment account: scope, choices, assumptions, labels and limits", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "extra money");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("What could extra money in an investment account add by my retirement month?");
    expect(text).toContain("Extra $50 a month into Roth IRA until January 2056");
    for (const phrase of [
      "one investment account", "every month or just once", "retirement month", "saved plan", "Without the extra", "With the extra", "Illustrative balance",
      "No investment growth", "Using your confirmed plan return", "Explore other returns", "today's dollars", "exact extra deposits",
      "not a prediction", "taxes", "fees", "employer match", "Nothing is saved or changed", "locking, switching profiles",
    ]) expect(text, phrase).toContain(phrase);
  });

  it("explains what happens when the numbers are too large to show, and how to try again", () => {
    const input = container.querySelector<HTMLInputElement>('input[type="search"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "extra money");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    // Task item 2 (20 Oct 2026): the refused card ("A few details need attention") is reachable, so the Help says what it means and that Change the details reopens the choices.
    for (const phrase of ["too large to show", "A few details need attention", "nothing is calculated", "choose a nearer retirement month"]) expect(text, phrase).toContain(phrase);
    expect(text).not.toMatch(/guarantee|safe withdrawal/i);
  });

  it("finds the complete mobile setup, offline and removal guidance together", () => {
    const input=container.querySelector<HTMLInputElement>("input[type=search]")!;
    act(()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"mobile snapshots");input.dispatchEvent(new Event("input",{bubbles:true}));});
    const text=container.textContent??"";
    expect(text).toContain("How do I set up mobile snapshots on my phone?");
    expect(text).toContain("Can I use mobile snapshots away from my computer?");
    expect(text).toContain("How do I stop phone access or remove mobile snapshots?");
    expect(text).not.toContain("Getting started");
  });

  // The Settings card that holds the password controls is titled "Password protection"
  // (ProfileProtectionSection). Help must send people to a heading that exists.
  it("points to the Settings heading that exists for password protection and automatic locking", () => {
    const text = container.textContent ?? "";

    expect(text).not.toContain("Profile protection");
    expect(text).toContain("Settings → Profiles & security → Password protection");
    expect(text).toContain("Settings → Profiles & security → Password protection → Automatic locking");
  });

  it("lists every network request the app makes in the privacy answer, including Google Fonts", () => {
    const text = container.textContent ?? "";

    expect(text).toContain("Google Fonts");
    expect(text).not.toContain("The only network requests Vault Spend makes");
  });

  it("explains Futuristic's accent and glow choices and the Reduce motion option", () => {
    const text = container.textContent ?? "";
    expect(text).toContain("Ion Cyan, Rebel Pink, or Ultraviolet");
    expect(text).toContain("Neon intensity");
    expect(text).toContain("Reduce motion");
  });

  it("explains the Match your columns window for files with unfamiliar headers", () => {
    const text = container.textContent ?? "";
    expect(text).toContain("Importing a file with unfamiliar headers");
    expect(text).toContain("Match your columns");
    expect(text).toContain("remembers your choice for that account");
    expect(text).toContain("Change columns");
  });

  it("names the import tabs, skips matched bank categories, and explains Change", () => {
    const text = container.textContent ?? "";
    for (const tab of ["Bank categories", "Needs a category", "Transactions"]) expect(text).toContain(tab);
    expect(text).toContain("isn't asked again");
    expect(text).toContain("Change on the import screen");
  });

  it("explains that unsure import rows wait for a choice and that file category choices are remembered", () => {
    const text = container.textContent ?? "";
    expect(text).toContain("Needs a category");
    expect(text).toContain("opens in a window");
    expect(text).toContain("Leave the rest uncategorized");
    expect(text).toContain("remembers that choice for your next import");
    expect(text).not.toContain("or not use it");
  });

  it("explains that Select all works in batches of 250 and how Show more works", () => {
    const text = container.textContent ?? "";
    expect(text).toContain("at most 250 transactions at a time");
    expect(text).toContain("Show 50 more");
  });

  it("explains that a big selection can be moved to another account, and only moved", () => {
    const text = container.textContent ?? "";
    expect(text).toContain("Select all … to move");
    expect(text).toContain("up to 10,000");
    expect(text).toContain("the only thing you can do is Move to account");
  });

  it("explains that rules ignore store numbers", () => {
    expect(container.textContent).toContain("ignoring store numbers");
  });

  it("explains that a split merchant's rule is flagged for review, not applied silently", () => {
    expect(container.textContent).toContain("filed under more than one category");
  });

  it("finds the legal notice when searching for \"disclaimer\"", () => {
    const input = container.querySelector<HTMLInputElement>("input[type=search], input[placeholder*=earch]")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "disclaimer");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("legal notice");
  });

  it("finds the Transactions entry when searching for \"note\"", () => {
    const input = container.querySelector<HTMLInputElement>("input[type=search], input[placeholder*=earch]")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "note");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).toContain("Transactions");
  });
  it("finds the Member column help when searching for \"Member column\"", () => {
    const input = container.querySelector<HTMLInputElement>("input[type=search], input[placeholder*=earch]")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Member column");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.textContent).not.toContain("No results for");
    expect(container.textContent).toContain("The Member column appears as soon as you add a person");
  });
  it("explains the age-based comparisons: gross income, age groups, past data, unavailable benchmarks and privacy", () => {
    const text = container.textContent ?? "";

    expect(text).toContain("How do the age-based comparisons in Reports work?");
    expect(text).toContain("Income is before tax");
    expect(text).toContain("which survey age group");
    expect(text).toContain("past surveys");
    expect(text).toContain("nothing is substituted");
    expect(text).toContain("Your details");
    expect(text).toContain("nothing you enter is");
  });
});

describe("HelpView sections per tab (s12)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function show(focusTab?: Parameters<typeof HelpView>[0]["focusTab"]) {
    act(() => root.render(<HelpView focusTab={focusTab} />));
  }

  function search(text: string) {
    const input = container.querySelector<HTMLInputElement>("input[type=search]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  const sections = () => Array.from(container.querySelectorAll<HTMLDetailsElement>("details.help-tab"));

  it("has one section for every tab except Help, in sidebar order", () => {
    const tabs = [...NAV_ITEMS, ...PINNED_NAV_ITEMS].map((n) => n.id).filter((t) => t !== "help");
    expect(TAB_HELP.map((h) => h.tab)).toEqual(tabs);
    show();
    expect(sections().map((d) => d.id)).toEqual(tabs.map((t) => `help-${t}`));
  });

  it("gives each section its title, a one-sentence summary and How do I steps", () => {
    show();
    expect(sections()).toHaveLength(11);
    for (const [i, details] of sections().entries()) {
      const help = TAB_HELP[i];
      expect(details.querySelector("summary")?.textContent).toContain(help.title);
      const first = details.querySelector(":scope > p, :scope > .help-tab-body > p");
      expect(first?.textContent, help.title).toBe(help.summary);
      expect(help.summary.length, help.summary).toBeLessThanOrEqual(160);
      expect(help.summary, help.title).toMatch(/\.$/);
      const questions = Array.from(details.querySelectorAll(".help-howto"));
      expect(questions.length, help.title).toBeGreaterThan(0);
      for (const q of questions) {
        expect(q.querySelector("h3")?.textContent, help.title).toMatch(/^How do I /);
        const steps = q.querySelectorAll("ol > li").length;
        expect(steps, q.textContent ?? "").toBeGreaterThanOrEqual(2);
        expect(steps, q.textContent ?? "").toBeLessThanOrEqual(5);
      }
    }
  });

  it("starts with every section closed", () => {
    show();
    expect(sections()).toHaveLength(11);
    expect(sections().every((d) => !d.open)).toBe(true);
  });

  const topics = () => Array.from(container.querySelectorAll<HTMLDetailsElement>("details.help-topic"));
  const faqs = () => Array.from(container.querySelectorAll<HTMLDetailsElement>("details.help-faq-entry"));
  const toggle = (d: HTMLDetailsElement) =>
    act(() => {
      d.open = !d.open;
      d.dispatchEvent(new Event("toggle"));
    });

  it("folds every other topic and every FAQ question too, closed to start, titles still showing", () => {
    show();
    expect(topics().map((d) => d.querySelector("summary")?.textContent)).toEqual([
      "Getting started",
      "Sync your phone and computer",
      "Importing transactions",
      "Bulk setup-data import/export",
      "Exporting your data",
    ]);
    expect(topics().every((d) => !d.open)).toBe(true);
    expect(faqs().length).toBeGreaterThan(10);
    expect(faqs().every((d) => !d.open)).toBe(true);
    expect(faqs()[0].querySelector("summary h3")?.textContent).toBeTruthy();
  });

  it("opens and closes each topic and question on its own", () => {
    show();
    const [gettingStarted, importing] = topics();
    const [firstFaq, secondFaq] = faqs();
    toggle(gettingStarted);
    toggle(firstFaq);
    expect(gettingStarted.open).toBe(true);
    expect(firstFaq.open).toBe(true);
    expect(importing.open).toBe(false);
    expect(secondFaq.open).toBe(false);
    toggle(gettingStarted);
    expect(gettingStarted.open).toBe(false);
    expect(firstFaq.open).toBe(true);
  });

  it("opens every matching topic and question while searching", () => {
    show();
    search("backup");
    expect(faqs().length).toBeGreaterThan(0);
    expect(faqs().every((d) => d.open)).toBe(true);
    expect(topics().every((d) => d.open)).toBe(true);
  });

  it("opens the matching section when searching and hides the unrelated ones", () => {
    show();
    search("budget");
    expect(container.querySelector<HTMLDetailsElement>("#help-budget")?.open).toBe(true);
    expect(container.querySelector("#help-investments")).toBeNull();
    expect(container.querySelector("#help-recurring")).toBeNull();
  });

  it("still finds each tab by the words its old entry was tagged with", () => {
    show();
    for (const [word, tab] of [
      ["sankey", "reports"],
      ["reconcile", "accounts"],
      ["ctrl+k", "dashboard"],
      ["auto-contribute", "buckets"],
      ["price change", "recurring"],
      ["target allocation", "investments"],
      ["unassigned", "household"],
      ["year over year", "cashflow"],
      ["categorization rules", "settings"],
      ["auto-link", "ledger"],
    ]) {
      search(word);
      expect(container.querySelector<HTMLDetailsElement>(`#help-${tab}`)?.open, word).toBe(true);
    }
  });

  it("explains signs the same way everywhere, without calling a card or loan the other way around", () => {
    show();
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).not.toMatch(/other way around/);
    expect(text).not.toMatch(/payment is a positive amount/);
    expect(text).toContain("follows the same rule from its own side");
  });

  it("covers the Mobile snapshots card in the Settings section", () => {
    const settings = TAB_HELP.find((h) => h.tab === "settings")!;
    expect(settings.summary).toMatch(/phone/i);
    expect(settings.howTo.map((h) => h.question)).toContain("How do I see my money on my phone?");
    show();
    for (const word of ["phone", "mobile snapshots", "pairing"]) {
      search(word);
      expect(container.querySelector<HTMLDetailsElement>("#help-settings")?.open, word).toBe(true);
    }
  });

  it("opens and scrolls to the section a page's ? link asked for", () => {
    show("budget");
    const budget = container.querySelector<HTMLDetailsElement>("#help-budget")!;
    expect(budget.open).toBe(true);
    expect(budget.scrollIntoView).toHaveBeenCalled();
    expect(container.querySelector<HTMLDetailsElement>("#help-accounts")!.open).toBe(false);
  });

  it("describes where things are now", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      ["Hide amounts", "bottom of the sidebar"],
      ["Light, Dark or System", "Settings → Display → Appearance"],
      ["⋯", "Split"],
      ["Money out", "Money in"],
      ["Layout", "Customize"],
      ["Show names"],
    ]) {
      for (const w of words) expect(text, w).toContain(w);
    }
  });

  it("says how to change a card's size, and that saved layouts keep sizes (VS-115)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of ["How do I change how wide a card is?", "from narrow up to Half width", "Full width", "cards widen to fit", "keeps the card sizes"]) expect(text, words).toContain(words);
    // No single card offers both Quarter width and Full width, and Savings goals is not beside Recent transactions.
    expect(text).not.toContain("from Quarter width to Full width");
    expect(text).not.toContain("Beside your Recent transactions");
  });

  it("explains the Cash Flow Dashboard cards and how to add them (VS-119)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      "How do I put Cash Flow on the Dashboard?",
      "Six months at a glance", "Cash forecast", "Income vs. expenses", "This year vs. last year", "Top categories", "Top merchants", "Debt payoff planner",
      "+ Add widget and look under Cash Flow", "Pin to Dashboard", "Open full report",
      "minimum payment", "Debt-free in", "Full detail", "Never at this payment level",
    ]) expect(text, words).toContain(words);
    // The two older cards' own links are gone.
    expect(text).not.toContain("View Cash Flow");
    expect(text).not.toContain("Open payoff planner");
  });

  it("explains the Investments Dashboard cards, their link and the pinned account's jump (VS-120)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      "How do I put Investments on the Dashboard?",
      "+ Add widget and look under Investments",
      "Portfolio summary", "Portfolio value over time", "Holdings", "Allocation", "Target allocation", "Goal projection", "Accumulation & projection",
      "priced today", "Live prices last tried", "Prices are entered by hand.", "Accounts without holdings aren't included.",
      "five largest", "No targets set.", "Set your figures in the Growth calculator.", "today's dollars", "Full detail",
      "View in Investments", "compares each kind's share now against the target", "Live prices haven't been tried yet.",
    ]) expect(text, words).toContain(words);
    // Allocation's own link is gone: it reads Open full report like the rest.
    expect(text).not.toContain("View Investments");
  });

  it("explains the Budget, Recurring and Goals Dashboard cards and their Pin buttons (VS-121)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      "How do I put Budget, Recurring and Goals on the Dashboard?",
      "look under Budget, Recurring or Goals",
      "This month's budget", "Spending against the plan", "Upcoming bills", "Bills and income totals", "Bill calendar", "Bill costs", "Savings goals",
      "Pin to Dashboard", "List, Calendar and Audit", "Open full report", "Coming in", "needs a month", "days left",
      "always show this month",
    ]) expect(text, words).toContain(words);
  });

  it("explains the Accounts and Transactions Dashboard cards and their Pin buttons (VS-121)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      "How do I put Accounts and Transactions on the Dashboard?",
      "look under Accounts or Transactions",
      "What you own and owe", "Property and valuables", "Recent transactions",
      "at the foot of each of those sections",
      "foot of the More menu",
      "five most valuable", "20 rows",
      "Budget, Recurring, Goals, Accounts, Transactions and Household cards",
    ]) expect(text, words).toContain(words);
  });

  it("explains the Household Dashboard cards and their Pin buttons (VS-121)", () => {
    show();
    const text = container.textContent ?? "";
    for (const words of [
      "How do I put the Household report on the Dashboard?",
      "look under Household",
      "Spending by person, this month", "Budget by person",
      "at the foot of its section",
      "once the budget has loaded",
      "scrolls sideways",
      "always show this month",
      "Open full report opens the Household page on this month",
    ]) expect(text, words).toContain(words);
  });

  it("no longer mentions the top bar, the header or typing a minus sign", () => {
    show();
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/top bar/i);
    expect(text).not.toMatch(/header's/i);
    expect(text).not.toContain("Negative = money out");
    expect(text).not.toContain("+ Add note");
    expect(text).not.toContain("Split →");
  });
});


describe("HelpView names the review button as it reads", () => {
  it("calls the Transactions button Review transactions, not an inbox", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    act(() => root.render(<HelpView />));
    const text = host.textContent ?? "";
    expect(text).toContain("Review transactions");
    expect(text).not.toContain("Review inbox");
    act(() => root.unmount());
    host.remove();
  });
});

describe("HelpView search finds the 1.3.2 features by the words people use", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(<HelpView />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  function search(text: string) {
    const input = container.querySelector<HTMLInputElement>("input[type=search]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  it.each([
    ["statement layouts", "How do I reconcile an account against a statement?"],
    ["statement layout", "How do I reconcile an account against a statement?"],
    ["saved layouts", "How do I reconcile an account against a statement?"],
    ["re-check", "Can I ask questions about my spending in plain English?"],
    ["double-check", "Can I ask questions about my spending in plain English?"],
    ["account move", "How do I move transactions to another account?"],
    ["move history", "How do I move transactions to another account?"],
    ["update", "How do I update Vault Spend?"],
    ["smart app control", 'Windows says "An Application Control policy has blocked this file"'],
    ["application control", 'Windows says "An Application Control policy has blocked this file"'],
  ])("finds the right help for %s", (query, heading) => {
    search(query);
    expect(container.textContent).toContain(heading);
    // Search narrows the page: an entry that has nothing to do with the words is gone.
    expect(container.textContent).not.toContain("Can I save my own Dashboard layout?");
  });
});

// Owner review of the 1.3.3 notes: a "(month)" placeholder reads as a literal name that no heading has. Help names
// the month-titled headings with an example instead.
describe("HelpView month-titled headings", () => {
  it("shows an example month instead of a (month) placeholder", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => root.render(<>{TAB_HELP.flatMap((h) => h.more ?? []).map((item, i) => <p key={i}>{item}</p>)}</>));
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    act(() => root.unmount());
    expect(text).not.toContain("(month)");
    expect(text).toContain("for example Spending in March 2026 so far");
    expect(text).toContain("for example March 2026 by person");
  });
});

describe("HelpView on a phone", () => {
  afterEach(() => vi.restoreAllMocks());

  it("leaves out the questions about installing on Windows", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<HelpView />));
    const questions = [...container.querySelectorAll(".help-faq-entry h3")].map((h) => h.textContent);
    expect(questions.length).toBeGreaterThan(10);
    expect(questions.filter((q) => q!.includes("Windows"))).toEqual([]);
    expect(container.textContent).not.toContain("native Windows notification");
    act(() => root.unmount());
    container.remove();
  });
});
