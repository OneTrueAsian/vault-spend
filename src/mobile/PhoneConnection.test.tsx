// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PhoneConnection, isPhone } from "./PhoneConnection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const camera = vi.hoisted(() => ({ checkPermissions: vi.fn(), requestPermissions: vi.fn(), scan: vi.fn(), cancel: vi.fn() }));
vi.mock("@tauri-apps/plugin-barcode-scanner", () => ({ ...camera, Format: { QRCode: "QR_CODE" } }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement, paired: boolean, progress: string[];
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  paired = false;
  progress = ["waiting", "paired"];
  camera.checkPermissions.mockReset().mockResolvedValue("prompt");
  camera.requestPermissions.mockReset().mockResolvedValue("granted");
  camera.scan.mockReset().mockResolvedValue({ content: "vault-spend-app:1?i=scanned" });
  camera.cancel.mockReset().mockResolvedValue(undefined);
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) => {
    if (command === "phone_paired") return paired;
    if (command === "phone_pair_check") return progress.shift();
    if (command === "phone_forget") return false;
    return null;
  });
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
function type(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")!.set!.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

test("pairs with a pasted code once the computer approves", async () => {
  await act(async () => root.render(<PhoneConnection />));
  expect(button("Pair with computer").disabled).toBe(true);
  await act(async () => type(document.querySelector("textarea")!, "vault-spend-app:1?i=x"));
  await act(async () => button("Pair with computer").click());
  expect(invoke).toHaveBeenCalledWith("phone_pair_begin", { code: "vault-spend-app:1?i=x", label: "My phone" });
  expect(document.body.textContent).toContain("Approve this phone on your computer");
  await act(async () => vi.advanceTimersByTimeAsync(2000));
  expect(document.body.textContent).toContain("Paired with your computer");
});

test("shows the reason when pairing is refused", async () => {
  invoke.mockImplementation(async (command: string) => {
    if (command === "phone_paired") return false;
    throw "The pairing code expired or was refused. Get a new one from your computer.";
  });
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => type(document.querySelector("textarea")!, "bad"));
  await act(async () => button("Pair with computer").click());
  expect(document.querySelector("[role=alert]")?.textContent).toContain("expired or was refused");
});

test("forgetting says when the computer could not be told", async () => {
  paired = true;
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Forget this computer").click());
  expect(document.body.textContent).toContain("remove it on the computer under Approved phones");
  expect(document.querySelector("textarea")).not.toBeNull();
});

test("the Mobile snapshots shortcut can find this card", async () => {
  await act(async () => root.render(<PhoneConnection />));
  expect(document.querySelector('[data-setting-card="mobile-snapshots"]')).not.toBeNull();
});

test("each label is stacked above its box", async () => {
  await act(async () => root.render(<PhoneConnection />));
  expect(document.querySelectorAll(".phone-connection label")).toHaveLength(2);
  const css = readFileSync("src/mobile/PhoneConnection.css", "utf8");
  expect(css).toMatch(/\.phone-connection label \{[^}]*display: grid/);
});

test("only phones get this screen", () => {
  expect(isPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)", 5)).toBe(true);
  expect(isPhone("Mozilla/5.0 (Linux; Android 16)", 5)).toBe(true);
  expect(isPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 5)).toBe(true); // iPad
  expect(isPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X)", 0)).toBe(false);
  expect(isPhone("Mozilla/5.0 (Windows NT 10.0)", 10)).toBe(false);
});

test("Sync now brings the data from the computer and starts again on it", async () => {
  paired = true;
  sessionStorage.clear();
  invoke.mockImplementation(async (command: string) => (command === "phone_paired" ? true : { replaced: true }));
  const reload = vi.fn();
  vi.stubGlobal("location", { ...window.location, reload });
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Sync now").click());
  expect(invoke).toHaveBeenCalledWith("phone_sync", { automatic: false });
  expect(reload).toHaveBeenCalled();
  // The restarted page must not ask for the same copy again.
  expect(Number(sessionStorage.getItem("vault-spend-last-auto-sync"))).toBeGreaterThan(0);
  vi.unstubAllGlobals();
});

test("a failed download says why and keeps what is on screen", async () => {
  paired = true;
  invoke.mockImplementation(async (command: string) => {
    if (command === "phone_paired") return true;
    throw "Open and unlock your profile on your computer, then try again.";
  });
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Sync now").click());
  expect(document.querySelector("[role=alert]")?.textContent).toContain("Open and unlock");
});

test("scanning the computer's code pairs without any typing", async () => {
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Scan the code").click());
  expect(camera.requestPermissions).toHaveBeenCalled();
  expect(camera.scan).toHaveBeenCalledWith({ windowed: true, formats: ["QR_CODE"] });
  expect(invoke).toHaveBeenCalledWith("phone_pair_begin", { code: "vault-spend-app:1?i=scanned", label: "My phone" });
  expect(document.body.textContent).toContain("Approve this phone on your computer");
  expect(document.documentElement.classList.contains("scanning")).toBe(false);
});

test("while the camera is open the page steps aside and Cancel closes it", async () => {
  let stop: (reason: string) => void = () => undefined;
  camera.scan.mockReturnValue(new Promise((_, reject) => (stop = reject)));
  camera.cancel.mockImplementation(async () => stop("cancelled"));
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Scan the code").click());
  expect(document.documentElement.classList.contains("scanning")).toBe(true);
  await act(async () => button("Cancel").click());
  expect(document.documentElement.classList.contains("scanning")).toBe(false);
  expect(document.querySelector("[role=alert]")).toBeNull();
  expect(invoke).not.toHaveBeenCalledWith("phone_pair_begin", expect.anything());
});

test("a refused camera is explained and pasting still works", async () => {
  camera.requestPermissions.mockResolvedValue("denied");
  await act(async () => root.render(<PhoneConnection />));
  await act(async () => button("Scan the code").click());
  expect(camera.scan).not.toHaveBeenCalled();
  expect(document.querySelector("[role=alert]")?.textContent).toContain("camera");
  expect(document.querySelector("textarea")).not.toBeNull();
});

test("the card says where changes go when the phone sends them back", async () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
  paired = true;
  invoke.mockImplementation(async (command: string) => command === "phone_paired" || command === "phone_records_changes");
  await act(async () => root.render(<PhoneConnection />));
  expect(document.body.textContent).toContain("Changes made here go to your computer when you sync");
  vi.restoreAllMocks();
});
