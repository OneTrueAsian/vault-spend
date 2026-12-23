// @vitest-environment jsdom
import { expect, test } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { LineChart } from "./charts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("a narrow chart draws fewer axis labels so they don't run into each other", () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const points = Array.from({ length: 21 }, (_, year) => ({ label: `Yr ${year}`, value: year }));
  act(() => root.render(<LineChart points={points} width={300} maxLabels={11} caption="Projected balance by year" />));
  const xs = [...host.querySelectorAll("svg text")].filter((t) => t.textContent!.startsWith("Yr ")).map((t) => Number(t.getAttribute("x")));
  expect(xs.length).toBeGreaterThan(2);
  // "Yr 20" is about 36px wide at the axis size.
  xs.slice(1).forEach((x, i) => expect(x - xs[i]).toBeGreaterThanOrEqual(40));
  act(() => root.unmount());
});
