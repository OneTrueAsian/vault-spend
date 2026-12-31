// @vitest-environment jsdom
// The FAQ answers "how do I use it" for the features added since 1.3.4, under the words a person would type.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HelpView } from "./HelpView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<HelpView />));
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function search(text: string): string[] {
  const box = container.querySelector<HTMLInputElement>("input.help-search")!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setValue.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return [...container.querySelectorAll(".help-faq-entry summary")].map((s) => s.textContent ?? "");
}

describe("Help FAQ: new features", () => {
  it.each([
    ["receipt", "How do I attach a receipt to a transaction?"],
    ["paperclip", "How do I attach a receipt to a transaction?"],
    ["added by hand", "I added a purchase by hand. How do I stop it being counted twice?"],
    ["same purchase", "I added a purchase by hand. How do I stop it being counted twice?"],
    ["pending", "I added a purchase by hand. How do I stop it being counted twice?"],
    ["folder import", "Can Vault Spend pick up my bank exports from a folder?"],
    ["watch folder", "Can Vault Spend pick up my bank exports from a folder?"],
    ["exclude from budget", "How do I keep a one-off or paid-back expense out of my budget?"],
    ["reimburse", "How do I keep a one-off or paid-back expense out of my budget?"],
    ["free trial", "How do I keep track of a free trial or a subscription renewal?"],
    ["cancel", "How do I keep track of a free trial or a subscription renewal?"],
    ["add widget", "Can I put my reports on the Dashboard?"],
    ["pin to dashboard", "Can I put my reports on the Dashboard?"],
    ["show values", "Can I see the numbers behind a chart?"],
    ["iphone", "Is there an iPhone app, and how do I sync it with my computer?"],
    ["sync now", "Is there an iPhone app, and how do I sync it with my computer?"],
    ["payee", "Does Vault Spend suggest payees as I type?"],
    ["log out", "How do I log out or switch to another profile?"],
  ])("searching %s finds it", (query, question) => {
    expect(search(query)).toContain(question);
  });

  it("says that an exact repeat and a hand entry are different things", () => {
    search("import the same file twice");
    expect(container.querySelector(".help-faq-entry")!.textContent).toContain("added by hand");
  });
});
