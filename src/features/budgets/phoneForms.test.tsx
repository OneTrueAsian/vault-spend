// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PhoneDirection, PhoneField } from "../../shared/ui/PhoneField";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 }));
afterEach(() => vi.unstubAllGlobals());

test("on a phone a form box keeps a visible name and money has an out/in switch", () => {
  const host = document.createElement("div");
  const onChange = vi.fn();
  act(() => createRoot(host).render(<PhoneField label="Amount"><PhoneDirection direction="out" onChange={onChange} labels={["Money out", "Money in"]} /></PhoneField>));
  expect(host.textContent).toContain("Amount");
  const [, into] = host.querySelectorAll("button");
  act(() => into.click());
  expect(onChange).toHaveBeenCalledWith("in");
});
