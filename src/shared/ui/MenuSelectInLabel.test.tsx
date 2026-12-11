// @vitest-environment jsdom
// Most forms put a menu inside its field's <label>. WebKit passes a tap on an option on to the label's first
// button, the menu's own trigger, which opens the menu again. Cancelling the click's default stops that.
// jsdom does not pass the click on, so this checks the cancelling; the iOS simulator showed the reopening.
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";
import { MenuSelect } from "./MenuSelect";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Field() {
  const [value, setValue] = useState("a");
  return (
    <label>
      <span>Account</span>
      <MenuSelect ariaLabel="Account" value={value} onChange={setValue} options={[{ value: "a", label: "Alpha" }, { value: "b", label: "Bravo" }]} />
    </label>
  );
}

test.each(["the option", "the words in the option"])("choosing by tapping %s keeps the label from reopening the menu", async (where) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  await act(async () => root.render(<Field />));
  const trigger = container.querySelector<HTMLButtonElement>(".menu-select-toggle")!;
  await act(async () => trigger.click());
  const option = container.querySelector<HTMLButtonElement>('[data-value="b"][role="menuitemradio"]')!;
  const click = new MouseEvent("click", { bubbles: true, cancelable: true });
  await act(async () => void (where === "the option" ? option : option.querySelector("span")!).dispatchEvent(click));
  expect(click.defaultPrevented).toBe(true);
  expect(trigger.getAttribute("data-value")).toBe("b");
  expect(container.querySelector('[role="menu"]')).toBeNull();
  act(() => root.unmount());
  container.remove();
});
