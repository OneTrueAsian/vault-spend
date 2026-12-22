// @vitest-environment jsdom
// A newly installed phone app asks first: bring the data over from a computer, or start on the phone.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PhoneStart } from "./PhoneStart";
import { WELCOME_SEEN_STORAGE_KEY } from "../app/WelcomeDialog";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-barcode-scanner", () => ({ checkPermissions: vi.fn(), requestPermissions: vi.fn(), scan: vi.fn(), cancel: vi.fn(), Format: { QRCode: "QR_CODE" } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
const reload = vi.fn();
beforeEach(() => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)");
  vi.stubGlobal("location", { ...window.location, reload });
  localStorage.clear();
  reload.mockReset();
  invoke.mockReset().mockImplementation(async (command: string) => {
    if (command === "list_profiles") return [{ id: "default", name: "Default", is_active: true, icon_key: null, is_password_protected: false }];
    if (command === "phone_paired") return false;
    if (command === "phone_pair_check") return "paired";
    if (command === "phone_sync") return { replaced: true, waiting: [], unsent: [] };
    return null;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const render = () => act(async () => root.render(<PhoneStart><p>the app</p></PhoneStart>));
const press = (name: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
const type = (element: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
const text = () => document.body.textContent!;

test("a new phone is asked before the app opens", async () => {
  await render();
  expect(text()).toContain("Connect to my computer");
  expect(text()).toContain("Start on this phone");
  expect(text()).not.toContain("the app");
});

test("a phone that has used the app goes straight in", async () => {
  localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, "1");
  await render();
  expect(text()).toBe("the app");
});

test("a computer is never asked", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Windows NT 10.0)");
  await render();
  expect(text()).toBe("the app");
});

test("starting on the phone names the profile and is not asked again", async () => {
  await render();
  await type(document.querySelector("input")!, "  Sam  ");
  await press("Start on this phone");
  expect(invoke).toHaveBeenCalledWith("rename_profile", { id: "default", newName: "Sam" });
  expect(text()).toBe("the app");
  act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(text()).toBe("the app");
});

test("starting without a name keeps the profile as it is", async () => {
  await render();
  await press("Start on this phone");
  expect(invoke).not.toHaveBeenCalledWith("rename_profile", expect.anything());
  expect(text()).toBe("the app");
});

test("connecting pairs, brings the data over, and is not asked again", async () => {
  await render();
  await press("Connect to my computer");
  expect(invoke).not.toHaveBeenCalledWith("phone_sync", expect.anything());
  await type(document.querySelector("textarea")!, "vault-spend-app:1?i=x");
  await press("Pair with computer");
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: false });
  expect(reload).toHaveBeenCalled();
  act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(text()).toBe("the app");
});

test("someone who changes their mind can go back, and is asked again until they have chosen", async () => {
  await render();
  await press("Connect to my computer");
  await press("Back");
  expect(text()).toContain("Start on this phone");
  act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(text()).toContain("Start on this phone");
});
