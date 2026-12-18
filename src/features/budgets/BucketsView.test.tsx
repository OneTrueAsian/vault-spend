// @vitest-environment jsdom
//
// Goals page (s9): an empty Goals page explains what a goal is and offers "Create a goal" plus three
// starting points, as in the UI mockup, instead of one grey line above a lone "+ New goal" tile.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

import { BucketsView } from "./BucketsView";
import { startPrivacyMask } from "../../shared/lib/privacy";
import type { Bucket } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function bucket(over: Partial<Bucket> = {}): Bucket {
  return {
    id: 1,
    name: "Roof",
    target_amount: "2000.00",
    saved_amount: "500.00",
    target_date: null,
    account_id: null,
    account_name: null,
    member_id: null,
    member_name: null,
    sinking_amount: null,
    color: null,
    icon_key: null,
    tracks_account: false,
    monthly_pace: "0",
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(over: Partial<ComponentProps<typeof BucketsView>> = {}) {
  const props: ComponentProps<typeof BucketsView> = {
    buckets: [],
    accounts: [],
    familyMembers: [],
    onCreateBucket: vi.fn(),
    onUpdateBucketDetails: vi.fn(),
    onAddContribution: vi.fn(),
    onDeleteBucket: vi.fn(),
    layoutWidgets: [],
    onPinWidget: vi.fn(),
    ...over,
  };
  act(() => root.render(<BucketsView {...props} />));
  return props;
}

function button(text: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as
    | HTMLButtonElement
    | undefined;
}

function click(el: Element | undefined) {
  if (!el) throw new Error("element to click is missing");
  act(() => (el as HTMLElement).click());
}

function nameInput(): HTMLInputElement | null {
  return container.querySelector(".bucket-new-form input");
}

function hasNewGoalTile(): boolean {
  return [...container.querySelectorAll("button")].some((b) => /New goal/.test(b.textContent ?? ""));
}

describe("BucketsView empty page", () => {
  const starter = (name: string) =>
    [...container.querySelectorAll<HTMLButtonElement>(".goals-empty-starter")].find((b) => b.querySelector("b")?.textContent === name);

  it("matches the mockup: what a goal is for, Create a goal, and three starting points", () => {
    render();
    const blocks = container.querySelectorAll(".goals-empty");
    expect(blocks).toHaveLength(1);
    const block = blocks[0];
    expect(container.querySelector(".view-sub")?.textContent).toBe("Money you're setting aside for something");
    expect(block.querySelector(".goals-empty-icon svg")).not.toBeNull();
    expect(block.querySelector("h2")?.textContent).toBe("Save toward something");
    expect(block.textContent).toContain(
      "A goal is an amount you want to have by a date: a holiday, a new car, a cushion for emergencies, or a bill that comes once a year. Vault Spend shows how much to put aside each month to get there.",
    );
    const create = button("Create a goal");
    expect(create).toBeDefined();
    expect(block.contains(create!)).toBe(true);
    expect(create!.classList.contains("modal-secondary")).toBe(false);
    expect(block.textContent).toContain("Or start from one of these:");
    const starters = [...block.querySelectorAll(".goals-empty-starter")].map((b) => [b.querySelector("b")?.textContent, b.querySelector("span")?.textContent]);
    expect(starters).toEqual([
      ["Emergency fund", "3 months of your spending"],
      ["Holiday", "A trip next summer, you pick the amount"],
      ["Once-a-year bill", "Car insurance or a subscription, saved monthly"],
    ]);
    expect(hasNewGoalTile()).toBe(false);
    expect(container.querySelector(".empty-state")).toBeNull();
  });

  it("puts a rough amount on the emergency fund, from average monthly spending, and fills it in", () => {
    render({ avgMonthlySpend: "5547.14" });
    expect(starter("Emergency fund")?.querySelector("span")?.textContent).toBe("3 months of spending, about $16,600");
    click(starter("Emergency fund"));
    expect(nameInput()!.value).toBe("Emergency fund");
    expect(container.querySelector<HTMLInputElement>('.bucket-new-form input[placeholder="Target amount (optional)"]')!.value).toBe("16600");
  });

  it("an example opens the form with that name filled in, inside the same block", () => {
    render();
    click(starter("Holiday"));
    const input = nameInput();
    expect(input).not.toBeNull();
    expect(input!.value).toBe("Holiday");
    expect(container.querySelector(".goals-empty .bucket-new-form")).not.toBeNull();
    expect(button("Create a goal")).toBeUndefined();
    expect(hasNewGoalTile()).toBe(false);
  });

  it("Create a goal opens an empty form, and Cancel brings the empty block back", () => {
    render();
    click(button("Create a goal"));
    expect(nameInput()!.value).toBe("");
    click(button("Cancel"));
    expect(nameInput()).toBeNull();
    expect(container.querySelector(".goals-empty")).not.toBeNull();
    expect(button("Create a goal")).toBeDefined();
  });

  it("saving an example creates a goal with that name", () => {
    const props = render();
    click(starter("Emergency fund"));
    const form = container.querySelector(".bucket-new-form") as HTMLFormElement;
    act(() => form.requestSubmit());
    expect(props.onCreateBucket).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onCreateBucket).mock.calls[0][0]).toBe("Emergency fund");
  });

  it("with a goal there is no empty block, and the New goal tile is back", () => {
    render({ buckets: [bucket()] });
    expect(container.querySelector(".goals-empty")).toBeNull();
    expect(hasNewGoalTile()).toBe(true);
    expect(button("Create a goal")).toBeUndefined();
  });

  it("the New goal tile still opens an empty form once goals exist", () => {
    render({ buckets: [bucket()] });
    const tile = [...container.querySelectorAll("button")].find((b) => /New goal/.test(b.textContent ?? ""));
    click(tile);
    expect(nameInput()!.value).toBe("");
    expect(container.querySelector(".buckets-grid .bucket-new-form")).not.toBeNull();
  });
});

// QA-FUNC-004: a goal's name can be corrected from its Edit form.
describe("BucketsView renaming a goal", () => {
  const editForm = () => container.querySelector<HTMLFormElement>(".bucket-new-form")!;
  const goalName = () => container.querySelector<HTMLInputElement>('.bucket-new-form input[aria-label="Goal name"]');
  const setText = (input: HTMLInputElement, value: string) => {
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const save = () => button("Save") as HTMLButtonElement;
  const saveCall = (props: ComponentProps<typeof BucketsView>) => vi.mocked(props.onUpdateBucketDetails).mock.calls[0];

  it("shows the current name in the Edit form", () => {
    render({ buckets: [bucket({ name: "Roof" })] });
    click(button("Edit"));
    expect(goalName()!.value).toBe("Roof");
  });

  it("sends the new name, trimmed, along with the other details", () => {
    const props = render({ buckets: [bucket({ id: 7, name: "Roof", target_amount: "2000.00" })] });
    click(button("Edit"));
    setText(goalName()!, "  New roof ");
    act(() => editForm().requestSubmit());
    const call = saveCall(props);
    expect(call[0]).toBe(7);
    expect(call[1]).toBe("2000.00");
    expect(call[8]).toBe("New roof");
  });

  it("sends no name when it was left as it was, so nothing is renamed", () => {
    const props = render({ buckets: [bucket({ name: "Roof" })] });
    click(button("Edit"));
    act(() => editForm().requestSubmit());
    expect(saveCall(props)[8]).toBeNull();
  });

  it("will not save a blank or whitespace-only name", () => {
    const props = render({ buckets: [bucket({ name: "Roof" })] });
    click(button("Edit"));
    setText(goalName()!, "   ");
    expect(save().disabled).toBe(true);
    act(() => editForm().requestSubmit());
    expect(props.onUpdateBucketDetails).not.toHaveBeenCalled();
    expect(container.querySelector(".bucket-new-form")).not.toBeNull();
  });

  it("Cancel discards the typed name and changes nothing", () => {
    const props = render({ buckets: [bucket({ name: "Roof" })] });
    click(button("Edit"));
    setText(goalName()!, "Something else");
    click(button("Cancel"));
    expect(props.onUpdateBucketDetails).not.toHaveBeenCalled();
    expect(container.querySelector(".bucket-new-form")).toBeNull();
    expect(container.textContent).toContain("Roof");
    click(button("Edit"));
    expect(goalName()!.value).toBe("Roof");
  });

  it("closes the form once the save went through", async () => {
    const props = render({ buckets: [bucket()], onUpdateBucketDetails: vi.fn().mockResolvedValue(true) });
    click(button("Edit"));
    await act(async () => editForm().requestSubmit());
    expect(props.onUpdateBucketDetails).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".bucket-new-form")).toBeNull();
  });

  it("keeps the form open with what was typed when the save is refused (a name already in use)", async () => {
    render({ buckets: [bucket({ name: "Roof" })], onUpdateBucketDetails: vi.fn().mockResolvedValue(false) });
    click(button("Edit"));
    setText(goalName()!, "Holiday");
    await act(async () => editForm().requestSubmit());
    expect(container.querySelector(".bucket-new-form")).not.toBeNull();
    expect(goalName()!.value).toBe("Holiday");
  });
});

describe("BucketsView Add money says what is missing (VS-49)", () => {
  const panelEl = () => container.querySelector<HTMLFormElement>(".bucket-contribute-panel")!;
  const note = () => panelEl().querySelector("[data-contribution-missing]")?.textContent ?? null;
  const amountBox = () => panelEl().querySelector<HTMLInputElement>('input[aria-label="Contribution amount"]')!;
  const add = () => [...panelEl().querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Add")!;
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("names the amount, then the comma, and adds once it is usable", () => {
    const props = render({ buckets: [bucket()] });
    click(button("+ Add"));
    expect(add().disabled).toBe(true);
    expect(note()).toBe("Enter an amount.");
    type(amountBox(), "1,250.40");
    expect(note()).toBe("Leave out the comma: 1250.40");
    expect(amountBox().getAttribute("aria-invalid")).toBe("true");
    expect(add().disabled).toBe(true);
    act(() => panelEl().requestSubmit());
    expect(props.onAddContribution).not.toHaveBeenCalled();
    type(amountBox(), "-50");
    expect(note()).toBeNull();
    expect(amountBox().getAttribute("aria-invalid")).not.toBe("true");
    click(add());
    expect(props.onAddContribution).toHaveBeenCalledWith(1, expect.any(String), "-50", null);
  });
});

describe("BucketsView goal name says what is missing (VS-68)", () => {
  const note = () => container.querySelector("[data-goal-name-missing]")?.textContent ?? null;
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("asks for a goal name while Create is greyed out", () => {
    render();
    click(button("Create a goal"));
    expect(button("Create")!.disabled).toBe(true);
    expect(note()).toBe("Enter a goal name.");
    type(nameInput()!, "Holiday");
    expect(note()).toBeNull();
    expect(button("Create")!.disabled).toBe(false);
  });
});

describe("BucketsView Pin to Dashboard (VS-121)", () => {
  const pin = () => container.querySelector("[data-goals-pin]")!;

  it.each([["with goals", [bucket()]], ["with no goals yet", []]])("pins the Savings goals card %s", (_, buckets) => {
    const props = render({ buckets });
    expect(pin().textContent).toBe("Savings goalsPin to Dashboard");
    expect(pin().closest(".no-print")).not.toBeNull();
    click(pin().querySelector("button")!);
    expect(props.onPinWidget).toHaveBeenCalledWith("goals_overview");
  });

  it("shows Pinned once the card is on the Dashboard", () => {
    render({ buckets: [bucket()], layoutWidgets: ["goals_overview"] });
    expect(pin().textContent).toBe("Savings goalsPinned ✓");
  });
});

describe("BucketsView with Hide amounts on", () => {
  afterEach(() => {
    document.documentElement.removeAttribute("data-privacy");
    vi.useRealTimers();
  });

  it("shows no figure for a goal that is behind schedule", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 15, 12));
    render({ buckets: [bucket({ target_date: "2027-03-15", monthly_pace: "10.00", sinking_amount: "21.00" })] });
    expect(container.querySelector('[data-goal-status="behind"]')).not.toBeNull();
    expect(container.querySelector("[data-goal-needs]")!.textContent).toBe("needs $375/mo");
    document.documentElement.setAttribute("data-privacy", "on");
    const stop = startPrivacyMask(container);
    try {
      expect(container.querySelector("[data-goal-needs]")!.textContent).toBe("needs ••••/mo");
      expect(container.textContent).not.toMatch(/\$\s?\d/);
    } finally {
      stop();
    }
  });
});
