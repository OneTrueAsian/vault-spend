// @vitest-environment jsdom
//
// VS-160: a visible, keyboard-operable way to read the figures a chart already carries in its screen-reader table.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ChartValues } from "./ChartValues";
import { PRIVACY_MASK, startPrivacyMask } from "../lib/privacy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const table = (
  <table>
    <caption>Spending by day</caption>
    <tbody>
      <tr><th scope="row">Mon</th><td>$1,234.50</td></tr>
    </tbody>
  </table>
);

const button = () => host.querySelector<HTMLButtonElement>("button")!;
const wrapper = () => document.getElementById(button().getAttribute("aria-controls")!)!;
const press = (key: string) =>
  act(() => {
    // jsdom does not turn Enter or Space on a button into a click, so dispatch the keys and the click a browser would.
    button().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    button().click();
    button().dispatchEvent(new KeyboardEvent("keyup", { key, bubbles: true }));
  });

describe("ChartValues", () => {
  it("is closed by default and keeps the table in the visually hidden wrapper", () => {
    act(() => root.render(<ChartValues>{table}</ChartValues>));
    expect(button().type).toBe("button");
    expect(button().textContent).toBe("Show values");
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(wrapper().classList.contains("sr-only")).toBe(true);
    expect(wrapper().classList.contains("chart-values")).toBe(false);
    expect(wrapper().querySelector("table")).not.toBeNull();
  });

  it("opens and closes on click, Enter and Space, flipping the label and aria-expanded", () => {
    act(() => root.render(<ChartValues>{table}</ChartValues>));
    for (const how of ["click", "Enter", " "]) {
      if (how === "click") act(() => button().click());
      else press(how);
      expect(button().getAttribute("aria-expanded")).toBe("true");
      expect(button().textContent).toBe("Hide values");
      expect(wrapper().classList.contains("chart-values")).toBe(true);
      expect(wrapper().classList.contains("sr-only")).toBe(false);
      if (how === "click") act(() => button().click());
      else press(how);
      expect(button().getAttribute("aria-expanded")).toBe("false");
      expect(button().textContent).toBe("Show values");
      expect(wrapper().classList.contains("sr-only")).toBe(true);
    }
  });

  it("keeps focus on the button after opening and closing", () => {
    act(() => root.render(<ChartValues>{table}</ChartValues>));
    act(() => button().focus());
    act(() => button().click());
    expect(document.activeElement).toBe(button());
    act(() => button().click());
    expect(document.activeElement).toBe(button());
  });

  it("reveals the same table nodes instead of re-creating them", () => {
    act(() => root.render(<ChartValues>{table}</ChartValues>));
    const before = host.querySelector("table");
    const cell = host.querySelector("td");
    act(() => button().click());
    expect(host.querySelector("table")).toBe(before);
    expect(host.querySelector("td")).toBe(cell);
    expect(host.querySelectorAll("table")).toHaveLength(1);
  });

  it("appends the optional label as a visually hidden suffix and keeps digits out of the accessible name", () => {
    act(() => root.render(<ChartValues label="for daily spending">{table}</ChartValues>));
    const suffix = button().querySelector<HTMLElement>(".sr-only");
    expect(suffix?.textContent).toContain("for daily spending");
    expect(button().textContent).toBe("Show values for daily spending");
    expect(button().textContent).not.toMatch(/\d/);
    expect(button().hasAttribute("aria-label")).toBe(false);
    act(() => button().click());
    expect(button().textContent).toBe("Hide values for daily spending");
    expect(button().textContent).not.toMatch(/\d/);
  });

  it("masks dollar figures in the table when Hide amounts is on and never puts a figure in an attribute", () => {
    act(() => root.render(<ChartValues label="for daily spending">{table}</ChartValues>));
    const stop = startPrivacyMask(document.body);
    try {
      act(() => button().click());
      expect(host.querySelector("td")!.textContent).toBe(PRIVACY_MASK);
      expect(host.textContent).not.toContain("1,234");
      for (const el of host.querySelectorAll("*")) {
        expect(el.getAttribute("aria-label") ?? "").not.toMatch(/\$|\d/);
      }
    } finally {
      stop();
    }
  });
});

describe("ChartValues render-function children", () => {
  it("passes whether the values are showing, so controls can exist only while they are visible", () => {
    act(() => root.render(<ChartValues>{(open) => (open ? <button type="button">Inside</button> : <p>closed</p>)}</ChartValues>));
    expect(host.textContent).not.toContain("Inside");
    act(() => host.querySelector<HTMLButtonElement>(".chart-values-toggle")!.click());
    expect(host.textContent).toContain("Inside");
  });
});
