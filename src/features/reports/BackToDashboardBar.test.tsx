// @vitest-environment jsdom
//
// VS-118: the banner on a page opened from a Dashboard card's "Open full report" link.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { BackToDashboardBar } from "./BackToDashboardBar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("BackToDashboardBar", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("says where the person came from and offers the way back", () => {
    act(() => { root.render(<BackToDashboardBar onBack={vi.fn()} />); });
    const bar = container.querySelector<HTMLElement>("[data-dashboard-return]")!;
    expect(bar.textContent).toContain("You came here from the Dashboard.");
    expect(bar.querySelector("button")!.textContent).toContain("Back to Dashboard");
  });

  it("calls its handler when Back to Dashboard is pressed", () => {
    const onBack = vi.fn();
    act(() => { root.render(<BackToDashboardBar onBack={onBack} />); });
    act(() => { container.querySelector<HTMLButtonElement>("[data-dashboard-return-back]")!.click(); });
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
