// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SyncReview, needsReview, type SyncResult } from "./SyncReview";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
const reload = vi.fn();
const close = vi.fn();
beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, reload });
  reload.mockClear();
  close.mockClear();
  invoke.mockReset().mockResolvedValue({ replaced: true, waiting: [], unsent: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const held = (op: string, over: object = {}) => ({
  operation_id: op,
  sequence: 1,
  outcome: {
    status: "held" as const,
    result: {
      title: "Coffee Shop",
      hold: { reason: "fields_changed", fields: ["amount"] },
      rows: [{ label: "Amount", phone: "-6", computer: "-9", money: true }],
      can_keep_phone: true,
      token: `token-${op}`,
      ...over,
    },
  },
});
const result = (over: Partial<SyncResult>): SyncResult => ({ replaced: false, waiting: [], unsent: [], ...over });
const render = (initial: SyncResult) => act(async () => root.render(<SyncReview initial={initial} onClose={close} />));
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const click = (name: string) => act(async () => button(name).click());
const text = () => document.body.textContent!;

test("only held or unsent changes ask for anything", () => {
  expect(needsReview(result({}))).toBe(false);
  expect(needsReview(result({ replaced: true }))).toBe(false);
  expect(needsReview(result({ waiting: [held("a")] }))).toBe(true);
  expect(needsReview(result({ unsent: [{ title: "Rent", rows: [] }] }))).toBe(true);
});

test("shows both versions and sends nothing until one is chosen", async () => {
  await render(result({ waiting: [held("a"), { operation_id: "b", sequence: 2, outcome: { status: "waiting", result: { on: "a" } } }] }));
  expect(text()).toContain("Coffee Shop");
  expect(text()).toContain("On this phone");
  expect(text()).toContain("On your computer");
  expect(text()).toContain("-$6.00");
  expect(text()).toContain("-$9.00");
  expect(text()).toContain("1 later change is waiting for this one");
  expect(button("Save my choices").disabled).toBe(true);
  expect(invoke).not.toHaveBeenCalled();
});

test("sends the choice with what was shown, and starts again on the new copy", async () => {
  await render(result({ waiting: [held("a")] }));
  await click("Keep phone's");
  expect(button("Keep phone's").getAttribute("aria-pressed")).toBe("true");
  await click("Save my choices");
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: false, choices: [{ operation_id: "a", keep: "phone", seen: ["token-a"] }] });
  expect(reload).toHaveBeenCalled();
});

test("a second question about the same change keeps the first yes", async () => {
  invoke.mockResolvedValueOnce(
    result({ waiting: [held("a", { hold: { reason: "balance_review", review: { integrity: false, reasons: ["It is older than the records"] } }, token: "second" })] }),
  );
  await render(result({ waiting: [held("a")] }));
  await click("Keep phone's");
  await click("Save my choices");
  expect(text()).toContain("saved balance");
  expect(text()).toContain("It is older than the records");
  expect(button("Keep phone's").getAttribute("aria-pressed")).toBe("false");
  await click("Keep phone's");
  await click("Save my choices");
  expect(invoke).toHaveBeenLastCalledWith("phone_sync", { automatic: false, choices: [{ operation_id: "a", keep: "phone", seen: ["token-a", "second"] }] });
});

test("offers only the computer's version when the phone's can't be applied", async () => {
  await render(result({ waiting: [held("a", { hold: { reason: "linked_transaction" }, can_keep_phone: false })] }));
  expect(button("Keep phone's")).toBeUndefined();
  expect(text()).toContain("linked to a transfer or payment");
  await click("Keep computer's");
  await click("Save my choices");
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: false, choices: [{ operation_id: "a", keep: "computer", seen: ["token-a"] }] });
});

test("a name the computer already has is explained as that", async () => {
  await render(result({ waiting: [held("a", { hold: { reason: "name_taken", name: "Clash" }, can_keep_phone: false })] }));
  expect(text()).toContain('Your computer already has "Clash"');
  expect(text()).not.toContain("waiting for an earlier change");
});

test("an import with rows the computer already has says so", async () => {
  await render(result({ waiting: [held("a", { hold: { reason: "already_there", count: 3 } })] }));
  expect(text()).toContain("Your computer already has 3 of these transactions");
  expect(text()).not.toContain("waiting for an earlier change");
});

test("says why a choice could not be saved and keeps the question open", async () => {
  invoke.mockRejectedValueOnce("Your computer couldn't be reached.");
  await render(result({ waiting: [held("a")] }));
  await click("Keep computer's");
  await click("Save my choices");
  expect(document.querySelector("[role=alert]")?.textContent).toContain("couldn't be reached");
  expect(close).not.toHaveBeenCalled();
});

test("changes the computer can never take are listed, and given up only after a second yes", async () => {
  await render(result({ unsent: [{ title: "Rent", rows: [{ label: "Amount", phone: "-900", computer: "", money: true }] }] }));
  expect(text()).toContain("Rent");
  expect(text()).toContain("-$900.00");
  await click("Discard these changes");
  expect(invoke).not.toHaveBeenCalled();
  await click("Yes, discard 1 change");
  expect(invoke).toHaveBeenCalledWith("phone_discard_changes");
  expect(reload).toHaveBeenCalled();
});

test("deciding later sends nothing", async () => {
  await render(result({ waiting: [held("a")] }));
  await click("Decide later");
  expect(close).toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});
