// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { StackedRows } from "./StackedRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A small category is a sliver a few pixels wide, so a finger cannot pick one out of a bar.
test("on a phone, tapping a person's bar lists all their categories", () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<StackedRows caption="Spending by person" tickLabel="What they earned"
    rows={[{ label: "Alex", tick: 2450, segments: [{ category: "Dining Out", amount: 90 }, { category: "Gas", amount: 5 }] }]} />));
  act(() => container.querySelector<HTMLButtonElement>("button.stacked-rows-track")!.click());
  const panel = document.querySelector(".chart-details")!.textContent!;
  for (const part of ["Alex", "Dining Out", "$90.00", "Gas", "$5.00", "What they earned", "$2,450.00"]) expect(panel).toContain(part);
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

test("on a phone each bar has its own full-width line under the name and total", () => {
  expect(readFileSync("src/app/Phone.css", "utf8")).toContain('grid-template-areas: "label total" "track track"');
});
