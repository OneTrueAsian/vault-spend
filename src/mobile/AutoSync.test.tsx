// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AutoSync } from "./AutoSync";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
const reload = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  vi.stubGlobal("location", { ...window.location, reload });
  reload.mockClear();
  invoke.mockReset().mockResolvedValue({ replaced: false });
  container = document.createElement("div");
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const unlocked = () => act(async () => void window.dispatchEvent(new Event("vault-spend-unlocked")));

test("syncs when the app opens, and again after being away, but not in a loop", async () => {
  await act(async () => root.render(<AutoSync />));
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: true });
  await unlocked();
  expect(invoke).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(60_000);
  await unlocked();
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(reload).not.toHaveBeenCalled();
});

test("starts the page again on a new copy, and the new page does not sync again", async () => {
  invoke.mockResolvedValue({ replaced: true });
  await act(async () => root.render(<AutoSync />));
  expect(reload).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
  root = createRoot(container);
  await act(async () => root.render(<AutoSync />));
  expect(invoke).toHaveBeenCalledTimes(1);
});

test("stays quiet when the computer cannot be reached", async () => {
  invoke.mockRejectedValue("Your computer couldn't be reached.");
  await act(async () => root.render(<AutoSync />));
  expect(container.textContent).toBe("");
});
