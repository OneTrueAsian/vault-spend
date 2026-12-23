// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MobileOfflineApp } from "./MobileOfflineApp";
import { SETUP_PHASE_LABEL } from "./mobileSetupPhases";
import type { MobileRepository } from "./mobileRepository";

const mocks = vi.hoisted(() => ({ shellReady: false, refresh: vi.fn(), complete: vi.fn() }));
vi.mock("./mobileOfflineStatus", async (original) => ({
  ...(await original<typeof import("./mobileOfflineStatus")>()),
  startOfflineShell: async (report: (status: unknown) => void) => {
    report({ ready: mocks.shellReady, updateWaiting: false, message: "" });
    return () => undefined;
  },
}));
vi.mock("./mobileConnection", async (original) => ({
  ...(await original<typeof import("./mobileConnection")>()),
  readMobileStatus: async () => ({ csrf: "x" }),
  logoutMobile: async () => undefined,
  redeemMobilePairing: async () => "claim",
  completeMobilePairing: mocks.complete,
}));
vi.mock("./mobileSession", async (original) => ({
  ...(await original<typeof import("./mobileSession")>()),
  refreshSelectedMobile: mocks.refresh,
  forgetMobileAccess: async () => true,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, container: HTMLDivElement;
const repository = {
  load: async () => ({ snapshots: [], active: null, errors: [] }),
  remembered: async () => false,
  subscribe: () => () => undefined,
  accessFence: async () => 0,
  remember: async () => undefined,
  select: async () => undefined,
} as unknown as MobileRepository;
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const text = () => document.body.textContent!;

beforeEach(() => {
  mocks.shellReady = false;
  mocks.complete.mockReset().mockResolvedValue(undefined);
  mocks.refresh.mockReset().mockResolvedValue({ installationId: "i", profiles: [{ id: "p" }] });
  window.location.hash = "#pair=" + "a".repeat(64);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

test("the pairing form names its phase, and approval moves the phone to saving its first offline copy", async () => {
  mocks.refresh.mockReturnValue(new Promise(() => undefined));
  await act(async () => root.render(<MobileOfflineApp repository={repository} />));
  expect(text()).toContain(SETUP_PHASE_LABEL.pair);
  expect(text()).toContain("On your computer you should see:");
  expect(text()).not.toContain(SETUP_PHASE_LABEL.snapshot);
  await act(async () => button("Request desktop approval").click());
  expect(text()).toContain(SETUP_PHASE_LABEL.snapshot);
  expect(text()).toContain("Your computer approved this phone.");
  expect(text()).not.toContain("Ready offline");
  expect(text()).not.toContain(SETUP_PHASE_LABEL.pair);
});

test("while the first copy downloads the status says it is saving, and says nothing is saved again if that fails", async () => {
  let fail!: (reason: unknown) => void;
  mocks.refresh.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
  await act(async () => root.render(<MobileOfflineApp repository={repository} />));
  await act(async () => button("Request desktop approval").click());
  expect(text()).toContain("Saving your offline copy…");
  expect(text()).not.toContain("No snapshot saved on this device.");
  await act(async () => fail(new Error("offline")));
  expect(text()).not.toContain("Saving your offline copy…");
  expect(text()).toContain("No snapshot saved on this device.");
});

test("approval clears the waiting-for-approval message while the copy downloads", async () => {
  vi.useFakeTimers();
  try {
    const { MobileConnectionError } = await import("./mobileConnection");
    const { mobileConnectionMessage } = await import("./mobileSession");
    const pending = Object.assign(Object.create(MobileConnectionError.prototype), { code: "mobile_confirmation_pending", message: "Waiting" });
    mocks.complete.mockRejectedValueOnce(pending);
    mocks.refresh.mockReturnValue(new Promise(() => undefined));
    await act(async () => root.render(<MobileOfflineApp repository={repository} />));
    await act(async () => button("Request desktop approval").click());
    expect(text()).toContain(mobileConnectionMessage(pending));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(text()).toContain("Your computer approved this phone.");
    expect(text()).not.toContain(mobileConnectionMessage(pending));
  } finally {
    vi.useRealTimers();
  }
});

test("once the copy is saved the first-copy stage is over", async () => {
  await act(async () => root.render(<MobileOfflineApp repository={repository} />));
  await act(async () => button("Request desktop approval").click());
  expect(text()).not.toContain(SETUP_PHASE_LABEL.snapshot);
  expect(text()).not.toContain("approved this phone");
});

test("Forget this phone drops the approval message left by a copy that never saved", async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  mocks.refresh.mockRejectedValue(new Error("offline"));
  await act(async () => root.render(<MobileOfflineApp repository={repository} />));
  await act(async () => button("Request desktop approval").click());
  expect(text()).toContain("Your computer approved this phone.");
  await act(async () => button("Forget this phone").click());
  await act(async () => button("Remove saved data").click());
  expect(text()).not.toContain("approved this phone");
  expect(text()).not.toContain(SETUP_PHASE_LABEL.snapshot);
});

test("a request still waiting on the desktop does not claim approval", async () => {
  const { MobileConnectionError } = await import("./mobileConnection");
  mocks.complete.mockRejectedValue(Object.assign(Object.create(MobileConnectionError.prototype), { code: "mobile_confirmation_pending", message: "Waiting" }));
  await act(async () => root.render(<MobileOfflineApp repository={repository} />));
  await act(async () => button("Request desktop approval").click());
  expect(text()).not.toContain(SETUP_PHASE_LABEL.snapshot);
  expect(text()).not.toContain("approved this phone");
});
