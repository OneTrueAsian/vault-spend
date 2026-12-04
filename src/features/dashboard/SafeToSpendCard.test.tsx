// @vitest-environment jsdom
//
// Safe to spend buffer (owner decision, 28 Nov 2026): the buffer is a slider as in the redesign demo
// (0 to $10,000 in $250 steps, a read-only amount beside it), not a number box. The slider saves once
// when the move is finished, not on every tick of a drag.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const ui = vi.hoisted(() => ({
  getProfileUiState: vi.fn(async (_key: string): Promise<string | null> => null),
  setProfileUiState: vi.fn(async (_key: string, _value: string, _generation: number) => {}),
  getCurrentGeneration: vi.fn(async () => 3),
}));
vi.mock("../../shared/lib/profileUiState", () => ui);

import { SafeToSpendCard } from "./SafeToSpendCard";
import type { BillAwareForecast } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const forecast: BillAwareForecast = {
  uses_recurring: true,
  start_balance: "5000.00",
  points: [],
  events: [],
  daily_baseline: "0",
  enough_history: true,
};

describe("Safe to spend buffer slider", () => {
  let root: Root;
  let container: HTMLDivElement;

  async function show(saved: string | null = null) {
    ui.getProfileUiState.mockResolvedValue(saved);
    await act(async () => {
      root.render(<SafeToSpendCard forecast={forecast} onOpenRecurring={() => {}} />);
    });
    await act(async () => {}); // let the saved buffer load
  }
  const slider = () => container.querySelector<HTMLInputElement>('input[type="range"][aria-label="Buffer to keep"]');
  const move = async (value: string) => {
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(slider()!, value);
      slider()!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const release = async () => {
    await act(async () => {
      slider()!.dispatchEvent(new Event("change", { bubbles: true })); // the browser's "move finished"
    });
  };

  beforeEach(() => {
    ui.setProfileUiState.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is a slider from $0 to $10,000 in $250 steps, and the number box is gone", async () => {
    await show();
    const el = slider();
    expect(el).not.toBeNull();
    expect([el!.min, el!.max, el!.step, el!.value]).toEqual(["0", "10000", "250", "0"]);
    expect(container.querySelector('input:not([type="range"])')).toBeNull();
    expect(container.querySelector(".safe-buffer")?.textContent).toContain("Keep a buffer of");
  });

  it("puts a saved buffer back on the slider and shows it as an amount", async () => {
    await show("1500");
    expect(slider()!.value).toBe("1500");
    expect(container.querySelector("output")?.textContent).toBe("$1,500");
    expect(slider()!.getAttribute("aria-valuetext")).toBe("$1,500");
  });

  it("does not give the buffer amount to a screen reader while Hide amounts is on", async () => {
    document.documentElement.setAttribute("data-privacy", "on");
    try {
      await show("1500");
      expect(slider()!.getAttribute("aria-valuetext")).toBe("••••");
    } finally {
      document.documentElement.removeAttribute("data-privacy");
    }
  });

  it("changes the safe amount as the slider moves", async () => {
    await show();
    expect(container.querySelector(".safe-amount")?.textContent).toBe("$5,000.00");
    await move("2000");
    expect(container.querySelector(".safe-amount")?.textContent).toBe("$3,000.00");
    expect(container.querySelector("output")?.textContent).toBe("$2,000");
  });

  it("saves once when the move is finished, not on every tick", async () => {
    await show();
    await move("250");
    await move("500");
    await move("750");
    expect(ui.setProfileUiState).not.toHaveBeenCalled();
    await release();
    expect(ui.setProfileUiState).toHaveBeenCalledTimes(1);
    expect(ui.setProfileUiState).toHaveBeenCalledWith("safe_to_spend_buffer", "750", 3);
  });

  it("saves after a single step, as from a key press", async () => {
    await show();
    await move("250");
    await release();
    expect(ui.setProfileUiState).toHaveBeenCalledWith("safe_to_spend_buffer", "250", 3);
  });

  it("shows and uses an earlier buffer that is not a multiple of $250 exactly as saved", async () => {
    await show("300");
    expect(container.querySelector("output")?.textContent).toBe("$300");
    expect(container.querySelector(".safe-amount")?.textContent).toBe("$4,700.00");
  });

  it("shows an earlier buffer with cents the same way beside the slider and in the sum, not rounded in one place only (DASH-7)", async () => {
    await show("1234.56");
    expect(container.querySelector("output")?.textContent).toBe("$1,234.56");
    expect(slider()!.getAttribute("aria-valuetext")).toBe("$1,234.56");
    expect(container.textContent).toContain("− $1,234.56 buffer");
    expect(container.querySelector(".safe-amount")?.textContent).toBe("$3,765.44");
  });

  it("lets the slider reach a larger buffer saved earlier, so it never disagrees with the maths", async () => {
    await show("12000");
    expect(slider()!.max).toBe("12000");
    expect(slider()!.value).toBe("12000");
    expect(container.querySelector(".safe-amount")?.textContent).toBe("-$7,000.00");
  });
});
