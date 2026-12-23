// @vitest-environment jsdom
//
// Futuristic draws the income and expense bars as lit columns: a gradient from a bright top to a dimmer
// base, with a glow in the bar's own color. The chart gives each bar its gradient and color so the theme's
// CSS can use them; Default and Retro keep the plain fill attribute.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BarChart } from "./charts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const data = [
  { label: "Aug", values: [{ value: 9000, color: "var(--positive)", name: "Income" }, { value: 6000, color: "var(--negative)", name: "Expenses" }] },
  { label: "Sep", values: [{ value: 9100, color: "var(--positive)", name: "Income" }, { value: 5800, color: "var(--negative)", name: "Expenses" }] },
];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<BarChart data={data} />));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("BarChart bars", () => {
  it("marks every bar and keeps the plain fill for the other styles", () => {
    const bars = [...host.querySelectorAll<SVGRectElement>("rect.chart-bar")];
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.getAttribute("fill"))).toEqual(["var(--positive)", "var(--negative)", "var(--positive)", "var(--negative)"]);
  });

  it("gives each bar its color, for the glow", () => {
    const bars = [...host.querySelectorAll<SVGRectElement>("rect.chart-bar")];
    expect(bars.map((b) => b.style.color)).toEqual(["var(--positive)", "var(--negative)", "var(--positive)", "var(--negative)"]);
  });

  it("points each bar at a vertical gradient of its own color", () => {
    for (const bar of host.querySelectorAll<SVGRectElement>("rect.chart-bar")) {
      const ref = bar.style.getPropertyValue("--bar-fill");
      const id = /^url\(#(.+)\)$/.exec(ref)?.[1];
      expect(id, ref).toBeTruthy();
      const grad = host.querySelector(`linearGradient[id="${id}"]`);
      expect(grad, id).not.toBeNull();
      expect(grad!.getAttribute("y1")).toBe("0");
      expect(grad!.getAttribute("y2")).toBe("1");
      const stops = [...grad!.querySelectorAll("stop")].map((s) => (s as SVGStopElement).style.stopColor);
      for (const stop of stops) expect(stop).toContain(bar.style.color);
    }
  });

  it("uses ids no other chart on the page shares", () => {
    const second = document.createElement("div");
    document.body.appendChild(second);
    const other = createRoot(second);
    act(() => other.render(<BarChart data={data} />));
    const ids = [...document.querySelectorAll("linearGradient")].map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    act(() => other.unmount());
    second.remove();
  });
});

it("formats billion/trillion chart values without an unreadable number of millions",async()=>{
 const {fmtMoneyShort}=await import("./charts");
 expect(fmtMoneyShort(-9_999_999_002.99)).toBe("-$10B");expect(fmtMoneyShort(999_950_000)).toBe("$1B");expect(fmtMoneyShort(999_949_999)).toBe("$999.9M");expect(fmtMoneyShort(999_950_000_000)).toBe("$1T");expect(fmtMoneyShort(1250)).toBe("$1.3k");
});

describe("BarChart with a negative figure", () => {
  const mixed = [{ label: "Dec", values: [{ value: 3000, color: "var(--positive)" }, { value: -1000, color: "var(--accent)" }] }];
  const draw = () => act(() => root.render(<BarChart data={mixed} />));
  const num = (el: Element, name: string) => Number(el.getAttribute(name));

  it("draws it downward from zero, and a positive one upward", () => {
    draw();
    const zero = num(host.querySelector("line[data-zero]")!, "y1");
    const [up, down] = [...host.querySelectorAll("rect.chart-bar")];
    expect(num(up, "y") + num(up, "height")).toBeCloseTo(zero);
    expect(num(down, "y")).toBeCloseTo(zero);
    expect(num(down, "height")).toBeCloseTo(num(up, "height") / 3);
  });

  it("labels the axis on both sides of zero", () => {
    draw();
    const labels = [...host.querySelectorAll("text.axis-label")].map((t) => t.textContent!);
    expect(labels).toContain("$0");
    expect(labels.some((l) => l.startsWith("-$"))).toBe(true);
  });
});
