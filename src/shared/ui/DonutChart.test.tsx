// @vitest-environment jsdom
//
// A clickable donut slice is announced like the legend button for the same category: the amount reads
// as money ("$1,234.50"), not a bare number.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DonutChart } from "./charts";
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

describe("DonutChart", () => {
  it("names a clickable slice with its amount formatted as money", () => {
    act(() => root.render(<DonutChart data={[{ label: "Groceries", value: 1234.5, color: "red" }, { label: "Rent", value: 80, color: "blue" }]} onSelect={() => {}} />));
    const labels = [...host.querySelectorAll("circle[role='button']")].map((c) => c.getAttribute("aria-label"));
    expect(labels).toEqual(["Show Groceries spending, $1,234.50", "Show Rent spending, $80.00"]);
  });

  it("gives a slice no button name when nothing is selectable", () => {
    act(() => root.render(<DonutChart data={[{ label: "Groceries", value: 5, color: "red" }]} />));
    expect(host.querySelector("circle")?.getAttribute("aria-label")).toBeNull();
  });

  // Hover values (redesign): resting the pointer on a slice names it, its amount and its share. Hide amounts masks the
  // amount in this text like any other.
  it("gives every slice a hover title with its name, amount and share, selectable or not", () => {
    const data = [{ label: "Groceries", value: 75, color: "red" }, { label: "Rent", value: 25, color: "blue" }];
    act(() => root.render(<DonutChart data={data} />));
    expect([...host.querySelectorAll("circle title")].map((t) => t.textContent)).toEqual(["Groceries: $75.00 (75%)", "Rent: $25.00 (25%)"]);
    act(() => root.render(<DonutChart data={data} onSelect={() => {}} />));
    expect(host.querySelectorAll("circle title")).toHaveLength(2);
  });

});

describe("DonutChart values view (VS-160)", () => {
  const toggle = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show values") || b.textContent?.startsWith("Hide values"));
  const open = () => act(() => toggle()!.click());
  const rows = () => [...host.querySelectorAll(".chart-values tbody tr")].map((tr) => [...tr.children].slice(0, 3).map((c) => c.textContent));
  const data = [{ label: "Rent", value: 800, color: "red" }, { label: "Food", value: 199, color: "blue" }, { label: "Tiny", value: 0.5, color: "green" }];

  it("renders no button, table or wrapper unless valuesToggle is on", () => {
    act(() => root.render(<DonutChart data={data} onSelect={() => {}} />));
    expect(toggle()).toBeUndefined();
    expect(host.querySelector("table")).toBeNull();
    expect(host.querySelector(".chart-values, .sr-only")).toBeNull();
    expect(host.querySelectorAll("circle[role='button']")).toHaveLength(3);
  });

  it("lists one row per slice with money amounts and a share from the chart's own total, tiny slice included", () => {
    act(() => root.render(<DonutChart data={data} caption="Top categories" valuesToggle />));
    expect(toggle()?.textContent).toBe("Show values Top categories");
    expect(host.querySelector("caption")?.textContent).toBe("Top categories");
    open();
    expect(rows()).toEqual([["Rent", "$800.00", "80%"], ["Food", "$199.00", "20%"], ["Tiny", "$0.50", "<1%"]]);
    expect([...host.querySelectorAll("circle title")].map((t) => t.textContent)).toContain("Food: $199.00 (20%)");
  });

  it("shows shares that add up to the chart's rounding for ordinary data", () => {
    act(() => root.render(<DonutChart data={[{ label: "A", value: 75, color: "red" }, { label: "B", value: 25, color: "blue" }]} valuesToggle />));
    open();
    expect(rows().reduce((n, r) => n + parseInt(r[2]!, 10), 0)).toBe(100);
  });

  it("masks amounts but keeps shares when amounts are hidden, with no figure in any aria-label", () => {
    act(() => root.render(<DonutChart data={data} valuesToggle onSelect={() => {}} />));
    const stop = startPrivacyMask(document.body);
    try {
      open();
      expect(host.querySelector(".chart-values")!.textContent).not.toMatch(/\$\s?\d/);
      expect(rows().map((r) => r[1])).toEqual([PRIVACY_MASK, PRIVACY_MASK, PRIVACY_MASK]);
      expect(rows().map((r) => r[2])).toEqual(["80%", "20%", "<1%"]);
      for (const el of host.querySelectorAll(".chart-values *, .chart-values-toggle")) expect(el.getAttribute("aria-label") ?? "").not.toMatch(/\$|\d/);
    } finally {
      stop();
    }
  });

  it("adds an Open button per row only while open, calling the same handler as the slice", () => {
    const picked: string[] = [];
    act(() => root.render(<DonutChart data={data} valuesToggle onSelect={(l) => picked.push(l)} />));
    const counts = () => [...host.querySelectorAll("table tr")].map((tr) => tr.children.length);
    expect(host.querySelectorAll("table button")).toHaveLength(0);
    expect(new Set(counts())).toEqual(new Set([3]));
    open();
    expect(new Set(counts())).toEqual(new Set([4]));
    expect(host.querySelectorAll("table th")).toHaveLength(4);
    const buttons = [...host.querySelectorAll<HTMLButtonElement>("table button")];
    expect(buttons.map((b) => b.textContent)).toEqual(["Open Rent", "Open Food", "Open Tiny"]);
    act(() => buttons[1].click());
    act(() => host.querySelectorAll<SVGCircleElement>("circle[role='button']")[1].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(picked).toEqual(["Food", "Food"]);
    act(() => toggle()!.click());
    expect(host.querySelectorAll("table button")).toHaveLength(0);
    expect(new Set(counts())).toEqual(new Set([3]));
  });

  it("has no Open column when nothing is selectable", () => {
    act(() => root.render(<DonutChart data={data} valuesToggle />));
    open();
    expect(host.querySelectorAll("table th")).toHaveLength(3);
    expect(host.querySelectorAll("table button")).toHaveLength(0);
  });
});
