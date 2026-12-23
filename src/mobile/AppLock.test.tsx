// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AppLock } from "./AppLock";

const { authenticate, checkStatus } = vi.hoisted(() => ({ authenticate: vi.fn(), checkStatus: vi.fn() }));
vi.mock("@tauri-apps/plugin-biometric", () => ({ authenticate, checkStatus }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
let visibility: DocumentVisibilityState = "visible";
beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  visibility = "visible";
  vi.useFakeTimers({ now: 1_000_000 });
  sessionStorage.clear();
  authenticate.mockReset().mockResolvedValue(undefined);
  checkStatus.mockReset().mockResolvedValue({ isAvailable: true });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const open = () => act(async () => root.render(<AppLock><p>balance</p></AppLock>));
const cover = () => document.querySelector<HTMLDialogElement>("dialog.app-lock");
const turn = (next: DocumentVisibilityState) =>
  act(async () => {
    visibility = next;
    document.dispatchEvent(new Event("visibilitychange"));
  });
const leaveFor = async (ms: number) => {
  await turn("hidden");
  vi.setSystemTime(Date.now() + ms);
  await turn("visible");
};

test("nothing is shown until the phone says it is you", async () => {
  authenticate.mockRejectedValue(new Error("userCancel"));
  await open();
  expect(container.textContent).not.toContain("balance");
  expect(cover()?.textContent).toContain("Unlock");
});

test("Face ID or the phone passcode opens the app", async () => {
  await open();
  expect(authenticate).toHaveBeenCalledWith("Unlock Vault Spend", { allowDeviceCredential: true });
  expect(container.textContent).toContain("balance");
  expect(cover()).toBeNull();
});

test("the Unlock button asks again after a cancel", async () => {
  authenticate.mockRejectedValueOnce(new Error("userCancel"));
  await open();
  await act(async () => cover()!.querySelector("button")!.click());
  expect(container.textContent).toContain("balance");
});

test("a short trip away does not ask again, but the screen is covered while away", async () => {
  await open();
  await turn("hidden");
  expect(cover()).not.toBeNull();
  vi.setSystemTime(Date.now() + 59_000);
  await turn("visible");
  expect(cover()).toBeNull();
  expect(authenticate).toHaveBeenCalledTimes(1);
});

test("a minute away locks again and keeps the page underneath", async () => {
  await open();
  authenticate.mockRejectedValue(new Error("userCancel"));
  await leaveFor(60_000);
  expect(authenticate).toHaveBeenCalledTimes(2);
  expect(cover()?.textContent).toContain("Unlock");
  expect(container.textContent).toContain("balance");
});

test("leaving again briefly does not let a locked app open", async () => {
  authenticate.mockRejectedValue(new Error("userCancel"));
  await open();
  await leaveFor(1_000);
  expect(cover()).not.toBeNull();
  expect(container.textContent).not.toContain("balance");
});

test("a phone with no passcode has nothing to ask for", async () => {
  checkStatus.mockResolvedValue({ isAvailable: false, errorCode: "passcodeNotSet" });
  await open();
  expect(authenticate).not.toHaveBeenCalled();
  expect(container.textContent).toContain("balance");
});

test("the app restarting its own page does not ask twice, but a later start does", async () => {
  await open();
  act(() => void window.dispatchEvent(new Event("pagehide")));
  act(() => root.unmount());
  root = createRoot(container);
  await open();
  expect(authenticate).toHaveBeenCalledTimes(1);
  act(() => void window.dispatchEvent(new Event("pagehide")));
  act(() => root.unmount());
  root = createRoot(container);
  vi.setSystemTime(Date.now() + 11_000);
  await open();
  expect(authenticate).toHaveBeenCalledTimes(2);
});
