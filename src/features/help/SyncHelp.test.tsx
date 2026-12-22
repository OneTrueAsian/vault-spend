// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { HelpView } from "../../HelpView";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
afterEach(() => vi.unstubAllGlobals());

for (const [where, userAgent] of [["computer", "Mozilla/5.0 (Windows NT 10.0)"], ["phone", PHONE]]) {
  test(`the ${where}'s Help page shows how to sync the phone and computer, with pictures`, () => {
    vi.stubGlobal("navigator", { ...navigator, userAgent });
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() => root.render(<HelpView />));
    const card = host.querySelector("[data-sync-help]")!;
    expect(card.textContent).toContain("Sync your phone and computer");
    for (const label of ["Set up a phone", "Enable and show setup code", "Pair the phone app", "Connect to my computer", "Scan the code", "Approve phone", "Allow changes from this phone", "Sync now", "(from computer)"]) {
      expect(card.textContent, label).toContain(label);
    }
    const pictures = [...card.querySelectorAll("img")];
    expect(pictures).toHaveLength(8);
    pictures.forEach((img) => expect(img.getAttribute("alt")).toBeTruthy());
    act(() => root.unmount());
  });
}
