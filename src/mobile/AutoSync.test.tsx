// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { notifyDataWrite } from "../askVault/common/dataWriteEvents";
import { AutoSync, takeResumeTab } from "./AutoSync";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
let visibility: DocumentVisibilityState;
const reload = vi.fn();
const nothing = { replaced: false, ready: false, waiting: [], unsent: [] };
const answer = (sync: object) =>
  invoke.mockImplementation(async (command: string) => (command === "phone_apply" ? { ...nothing, replaced: true } : { ...nothing, ...sync }));
const calls = (command: string) => invoke.mock.calls.filter(([name]) => name === command).length;
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const start = () => act(async () => root.render(<AutoSync tab="budget" />));
const show = (state: DocumentVisibilityState) =>
  act(async () => {
    visibility = state;
    document.dispatchEvent(new Event("visibilitychange"));
  });

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.stubGlobal("location", { ...window.location, reload });
  reload.mockClear();
  invoke.mockReset();
  answer({});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("syncs when the app opens and every few seconds while it is on screen", async () => {
  await start();
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: true });
  await wait(10_000);
  expect(calls("phone_sync")).toBe(2);
  await show("hidden");
  await wait(60_000);
  expect(calls("phone_sync")).toBe(2);
  await show("visible");
  expect(calls("phone_sync")).toBe(3);
  await act(async () => void window.dispatchEvent(new Event("vault-spend-unlocked")));
  expect(calls("phone_sync")).toBe(4);
});

test("sends a change soon after it is made", async () => {
  await start();
  act(() => notifyDataWrite("create_manual_transaction"));
  await wait(2_000);
  expect(calls("phone_sync")).toBe(2);
});

test("puts a new copy in place and comes back to the same page", async () => {
  answer({ ready: true });
  await start();
  expect(calls("phone_apply")).toBe(1);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(takeResumeTab()).toBe("budget");
});

test("waits while a dialog is open, a field is in use or the screen was just touched", async () => {
  answer({ ready: true });
  const dialog = document.body.appendChild(document.createElement("div"));
  dialog.setAttribute("role", "dialog");
  await start();
  expect(calls("phone_apply")).toBe(0);
  dialog.remove();

  const toast = document.body.appendChild(document.createElement("div"));
  toast.className = "toast-stack";
  toast.innerHTML = "<button>Undo</button>";
  await wait(10_000);
  expect(calls("phone_apply")).toBe(0);
  toast.remove();

  const field = document.body.appendChild(document.createElement("input"));
  field.focus();
  await wait(10_000);
  expect(calls("phone_apply")).toBe(0);
  field.blur();

  await wait(7_000);
  act(() => void document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await wait(3_000);
  expect(calls("phone_apply")).toBe(0);
  await wait(10_000);
  expect(calls("phone_apply")).toBe(1);
});

const held = (token: string) => ({
  operation_id: "a",
  sequence: 1,
  outcome: { status: "held", result: { title: "Coffee Shop", hold: { reason: "fields_changed" }, rows: [], can_keep_phone: true, token } },
});

test("asks about a conflict once, and again only if it changes", async () => {
  answer({ waiting: [held("first")] });
  await start();
  const later = () => [...document.querySelectorAll("button")].find((b) => b.textContent === "Decide later");
  act(() => later()!.click());
  await wait(10_000);
  expect(later()).toBeUndefined();
  answer({ waiting: [held("second")] });
  await wait(10_000);
  expect(later()).toBeDefined();
});

test("does not ask about a conflict over an open form", async () => {
  answer({ waiting: [held("first")] });
  const field = document.body.appendChild(document.createElement("input"));
  field.focus();
  await start();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  field.blur();
  await wait(10_000);
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
});

test("stays quiet when the computer cannot be reached", async () => {
  invoke.mockRejectedValue("Your computer couldn't be reached.");
  await start();
  await wait(10_000);
  expect(container.textContent).toBe("");
  expect(reload).not.toHaveBeenCalled();
});

test("leaves typed text on screen for a minute after the typing stops", async () => {
  await start();
  answer({ ready: true });
  const field = document.body.appendChild(document.createElement("input"));
  field.value = "net worth";
  act(() => void field.dispatchEvent(new Event("input", { bubbles: true })));
  await wait(50_000);
  expect(calls("phone_apply")).toBe(0);
  await wait(10_000);
  expect(calls("phone_apply")).toBe(1);
});

test("does not wait once the typed text has left the screen", async () => {
  await start();
  answer({ ready: true });
  const field = document.body.appendChild(document.createElement("input"));
  field.value = "Coffee";
  act(() => void field.dispatchEvent(new Event("input", { bubbles: true })));
  field.remove();
  await wait(10_000);
  expect(calls("phone_apply")).toBe(1);
});

test("comes back to the same page after a choice is answered", async () => {
  invoke.mockImplementation(async (_command: string, args?: { choices?: unknown }) => (args?.choices ? { ...nothing, replaced: true } : { ...nothing, waiting: [held("first")] }));
  await start();
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
  act(() => button("Keep computer's").click());
  await act(async () => button("Save my choices").click());
  expect(reload).toHaveBeenCalledTimes(1);
  expect(takeResumeTab()).toBe("budget");
});

test("says syncing is paused after a choice is put off, until it is answered", async () => {
  answer({ waiting: [held("first")] });
  await start();
  const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  const paused = () => container.textContent!.includes("Syncing is paused");
  act(() => button("Decide later")!.click());
  await wait(10_000);
  expect(paused()).toBe(true);
  act(() => button("Review")!.click());
  expect(button("Decide later")).toBeDefined();
  act(() => button("Decide later")!.click());
  answer({});
  await wait(10_000);
  expect(paused()).toBe(false);
});
