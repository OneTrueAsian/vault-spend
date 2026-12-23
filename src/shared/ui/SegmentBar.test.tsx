// @vitest-environment jsdom
//
// VS-31 step 0 (F3): a labelled segment bar, one or more rows on one scale. Accounts uses it for
// "What you own and owe" (an Own row and an Owe row); Investments for "What your investments are in".
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SegmentBar, type SegmentRow } from "./SegmentBar";
import { startPrivacyMask } from "../lib/privacy";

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

const ownOwe: SegmentRow[] = [
  {
    label: "Own",
    segments: [
      { label: "Invested", amount: 25879, color: "var(--cat-1)" },
      { label: "Cash and savings", amount: 11188, color: "var(--cat-2)" },
      { label: "Property", amount: 17000, color: "var(--cat-3)" },
    ],
  },
  { label: "Owe", segments: [{ label: "Cards and loans", amount: 15824, color: "var(--negative)" }] },
];

const visualRows = () => [...host.querySelectorAll<HTMLElement>(".segment-bar-row")];
const segs = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>(".segment-bar-seg")];
const tableRows = () => [...host.querySelectorAll(".sr-only table tbody tr")].map((tr) => [...tr.children].map((c) => c.textContent));

describe("SegmentBar", () => {
  it("draws each row's segments on one scale set by the largest row total", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" />));
    const [own, owe] = visualRows();
    const scale = 25879 + 11188 + 17000;
    expect(segs(own).map((s) => s.style.width)).toEqual([25879, 11188, 17000].map((v) => `${(v / scale) * 100}%`));
    expect(segs(owe).map((s) => s.style.width)).toEqual([`${(15824 / scale) * 100}%`]);
    expect(segs(own)[0].style.background).toBe("var(--cat-1)");
  });

  // Owner, UAT of step 3: the page's key under the bar already names every part with its figure, so the bar
  // itself carries no labels.
  it("labels each row with its total, but writes nothing inside the segments", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" />));
    const [own, owe] = visualRows();
    expect(own.querySelector(".segment-bar-label")?.textContent).toBe("Own");
    expect(own.querySelector(".segment-bar-total")?.textContent).toBe("$54,067.00");
    expect([...segs(own), ...segs(owe)].map((s) => s.textContent)).toEqual(["", "", "", ""]);
  });

  it("can leave out the row label for a single-row bar", () => {
    act(() => root.render(<SegmentBar rows={[{ segments: ownOwe[0].segments }]} caption="What your investments are in" />));
    expect(visualRows()[0].querySelector(".segment-bar-label")).toBeNull();
  });

  it("names the picture without amounts, and gives screen readers the exact figures in a table", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" />));
    const pic = host.querySelector(".segment-bar")!;
    expect(pic.getAttribute("role")).toBe("img");
    expect(pic.getAttribute("aria-label")).toBe("What you own and owe");
    expect(host.querySelector(".sr-only table caption")?.textContent).toBe("What you own and owe");
    expect(tableRows()).toEqual([
      ["Own", "Invested", "$25,879.00"],
      ["Own", "Cash and savings", "$11,188.00"],
      ["Own", "Property", "$17,000.00"],
      ["Own", "Total", "$54,067.00"],
      ["Owe", "Cards and loans", "$15,824.00"],
      ["Owe", "Total", "$15,824.00"],
    ]);
  });

  it("gives a zero or negative segment no width but keeps its real figure", () => {
    const rows: SegmentRow[] = [{ label: "Owe", segments: [{ label: "Card (overpaid)", amount: -50, color: "var(--cat-1)" }, { label: "Loan", amount: 900, color: "var(--cat-2)" }, { label: "Empty", amount: 0, color: "var(--cat-3)" }] }];
    act(() => root.render(<SegmentBar rows={rows} caption="Owe" />));
    expect(segs(visualRows()[0]).map((s) => s.style.width)).toEqual(["0%", "100%", "0%"]);
    expect(tableRows()).toContainEqual(["Owe", "Card (overpaid)", "-$50.00"]);
    expect(tableRows()).toContainEqual(["Owe", "Total", "$850.00"]);
  });

  it("still shows a row whose only figure is negative (an overpaid card), rather than the empty message", () => {
    act(() => root.render(<SegmentBar rows={[{ label: "Owe", segments: [{ label: "Card (overpaid)", amount: -50, color: "var(--cat-1)" }] }]} caption="Owe" />));
    expect(host.querySelector(".empty-state")).toBeNull();
    expect(visualRows()[0].querySelector(".segment-bar-total")?.textContent).toBe("-$50.00");
    expect(tableRows()).toContainEqual(["Owe", "Card (overpaid)", "-$50.00"]);
  });

  it("shows a plain message when there is nothing to draw", () => {
    act(() => root.render(<SegmentBar rows={[{ label: "Own", segments: [{ label: "Cash", amount: 0, color: "var(--cat-1)" }] }]} caption="What you own and owe" emptyText="Add an account to see this." />));
    expect(host.querySelector(".segment-bar")).toBeNull();
    expect(host.querySelector(".empty-state")?.textContent).toBe("Add an account to see this.");
  });

  it("uses a default empty message for no rows", () => {
    act(() => root.render(<SegmentBar rows={[]} caption="Mix" />));
    expect(host.querySelector(".empty-state")?.textContent).toBe("Nothing to show yet.");
  });

  it("keeps amounts out of every attribute", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" />));
    for (const el of host.querySelectorAll("*")) {
      for (const attr of el.attributes) expect(attr.value, `${el.tagName} ${attr.name}`).not.toMatch(/\$\s?\d/);
    }
  });

  it("has every amount hidden when amounts are hidden", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" />));
    const stop = startPrivacyMask(host);
    expect(host.textContent).not.toMatch(/\$\s?\d/);
    stop();
  });

  it("offers exact investment amounts on hover and click when details are enabled", () => {
    act(() => root.render(<SegmentBar rows={[{ segments: ownOwe[0].segments }]} caption="Investment mix" details />));
    const target = segs(visualRows()[0])[0];
    expect(target.closest(".segment-bar-track")?.tagName).toBe("BUTTON");
    act(() => target.dispatchEvent(new MouseEvent("pointerover", { bubbles: true })));
    expect(document.querySelector(".chart-details")?.textContent).toContain("$25,879.00");
    act(() => target.click());
    expect(document.querySelector(".chart-details")?.getAttribute("role")).toBe("dialog");
    act(() => document.body.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
    expect(document.querySelector(".chart-details")).toBeNull();
  });
});

describe("SegmentBar values view (VS-160)", () => {
  const toggle = () => [...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Show values") || b.textContent?.startsWith("Hide values"));
  const valuesRows = () => [...host.querySelectorAll(".chart-values table tbody tr")].map((tr) => [...tr.children].slice(0, 3).map((c) => c.textContent));
  const rowButton = (row: string, what: string) => [...host.querySelectorAll<HTMLTableRowElement>(".chart-values tbody tr")]
    .find((tr) => tr.children[0].textContent === row && tr.children[1].textContent === what)?.querySelector<HTMLButtonElement>("button") ?? null;
  const open = () => act(() => toggle()!.click());
  const uneven: SegmentRow[] = [
    { label: "Own", segments: [{ label: "Invested", amount: 50000, color: "var(--cat-1)" }, { label: "Sliver", amount: 0.4, color: "var(--cat-2)" }] },
    { label: "Owe", segments: [] },
  ];

  it("has no Show values button, and keeps the table in sr-only, unless valuesToggle is on", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" details />));
    expect(toggle()).toBeUndefined();
    expect(host.querySelector(".sr-only table")).not.toBeNull();
    expect(host.querySelector(".chart-values")).toBeNull();
    expect(host.querySelector(".sr-only button")).toBeNull();
  });

  it("lists every segment of every row when opened, including a tiny share and a row with no segments", () => {
    act(() => root.render(<SegmentBar rows={uneven} caption="Mix" valuesToggle />));
    expect(toggle()?.textContent).toBe("Show values Mix");
    open();
    expect(valuesRows()).toEqual([
      ["Own", "Invested", "$50,000.00"],
      ["Own", "Sliver", "$0.40"],
      ["Own", "Total", "$50,000.40"],
      ["Owe", "Total", "$0.00"],
    ]);
  });

  it("uses the same units and rounding as the chart's own format", () => {
    act(() => root.render(<SegmentBar rows={uneven} caption="Mix" valuesToggle format={(n) => `${Math.round(n / 1000)}k`} />));
    open();
    expect(valuesRows()).toContainEqual(["Own", "Invested", "50k"]);
    expect(visualRows()[0].querySelector(".segment-bar-total")?.textContent).toBe("50k");
  });

  it("leaves no dollar figure in the visible table or any aria-label when amounts are hidden", () => {
    act(() => root.render(<SegmentBar rows={uneven} caption="Mix" valuesToggle details />));
    const stop = startPrivacyMask(document.body);
    try {
      open();
      expect(host.querySelector(".chart-values")!.textContent).not.toMatch(/\$\s?\d/);
      for (const el of host.querySelectorAll("*")) expect(el.getAttribute("aria-label") ?? "").not.toMatch(/\$|\d/);
    } finally {
      stop();
    }
  });

  it("adds no Details buttons when the chart itself offers no details", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle />));
    open();
    expect(host.querySelectorAll("table button")).toHaveLength(0);
    expect(host.querySelectorAll("table th")).toHaveLength(3);
  });

  it("gives each part a Details button that opens the segment's own panel, and focus returns to it on close", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle details />));
    expect(host.querySelectorAll("table button")).toHaveLength(0);
    open();
    const button = rowButton("Own", "Property")!;
    expect(button.textContent).toBe("Details Own · Property");
    expect(rowButton("Own", "Total")).toBeNull();
    act(() => button.focus());
    act(() => button.click());
    const panel = document.querySelector(".chart-details")!;
    expect(panel.getAttribute("role")).toBe("dialog");
    const viaValues = panel.textContent;
    act(() => document.querySelector<HTMLButtonElement>(".chart-details-close")!.click());
    expect(document.querySelector(".chart-details")).toBeNull();
    expect(document.activeElement).toBe(button);
    act(() => segs(visualRows()[0])[2].click());
    expect(document.querySelector(".chart-details")!.textContent).toBe(viaValues);
    expect(viaValues).toContain("$17,000.00");
  });

  it("adds no Details column while the values are hidden", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle details />));
    expect(host.querySelectorAll("table th")).toHaveLength(3);
    expect([...host.querySelectorAll("table tr")].every((tr) => tr.children.length === 3)).toBe(true);
    expect(host.textContent).not.toContain("Details");
  });

  it("leaves out the Group column when no bar has a group name, so the visible table has no empty column", () => {
    act(() => root.render(<SegmentBar rows={uneven.map(({ segments }) => ({ segments }))} caption="Mix" valuesToggle />));
    expect([...host.querySelectorAll("table th")].map((th) => th.textContent)).toEqual(["Part", "Amount"]);
    const widths = [...host.querySelectorAll("table tbody tr")].map((tr) => tr.children.length);
    expect(widths.every((n) => n === 2)).toBe(true);
  });

  it("adds the Details column only while open, with as many cells as headers in every row", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle details />));
    open();
    expect([...host.querySelectorAll("table th")].map((th) => th.textContent)).toEqual(["Group", "Part", "Amount", "Details"]);
    const rows = [...host.querySelectorAll("table tr")];
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every((tr) => tr.children.length === 4)).toBe(true);
    act(() => toggle()!.click());
    expect(host.querySelectorAll("table th")).toHaveLength(3);
    expect([...host.querySelectorAll("table tr")].every((tr) => tr.children.length === 3)).toBe(true);
  });

  it("closes a panel opened from a row's Details button when Hide values is pressed, leaving focus on the toggle", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle details />));
    open();
    act(() => rowButton("Own", "Property")!.click());
    expect(document.querySelector(".chart-details")).not.toBeNull();
    act(() => toggle()!.focus());
    act(() => toggle()!.click());
    expect(toggle()?.textContent).toContain("Show values");
    expect(document.querySelector(".chart-details")).toBeNull();
    expect(document.activeElement).toBe(toggle());
  });

  it("keeps a panel opened from a chart segment open when values are shown and hidden", () => {
    act(() => root.render(<SegmentBar rows={ownOwe} caption="What you own and owe" valuesToggle details />));
    act(() => segs(visualRows()[0])[2].click());
    expect(document.querySelector(".chart-details")).not.toBeNull();
    open();
    expect(document.querySelector(".chart-details")).not.toBeNull();
    act(() => toggle()!.focus());
    act(() => toggle()!.click());
    expect(toggle()?.textContent).toContain("Show values");
    expect(document.querySelector(".chart-details")).not.toBeNull();
    expect(document.activeElement).toBe(toggle());
  });
});
