// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { SignToggle } from "./SignToggle";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.unstubAllGlobals());

function Box() {
  const [value, setValue] = useState("12.50");
  return (<><input value={value} readOnly /><SignToggle value={value} onChange={setValue} /></>);
}

test("a phone can make an amount negative and back without a minus key", () => {
  vi.stubGlobal("navigator", { userAgent: "iPhone", maxTouchPoints: 5 });
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(<Box />));
  const press = () => act(() => host.querySelector("button")!.click());
  press();
  expect(host.querySelector("input")!.value).toBe("-12.50");
  press();
  expect(host.querySelector("input")!.value).toBe("12.50");
});

test("a computer, which has a minus key, gets no button", () => {
  const host = document.createElement("div");
  act(() => createRoot(host).render(<Box />));
  expect(host.querySelector("button")).toBeNull();
});
