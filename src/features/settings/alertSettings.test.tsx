// @vitest-environment jsdom
//
// VS-173: three optional alerts, each with its own switch beside the bill reminders, all off at first.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackgroundRemindersSection } from "./BackgroundRemindersSection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OFF = { budgets: false, low_balance: false, large_charges: false };
let root: Root, container: HTMLDivElement, allowed: boolean;

beforeEach(() => {
  allowed = true;
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) =>
    command === "get_alert_settings" ? { ...OFF } : command === "phone_allow_notifications" ? allowed : undefined,
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

const render = (tray = false) =>
  act(async () =>
    root.render(
      <BackgroundRemindersSection settings={{ tray_enabled: tray, autostart_enabled: false, autostart_supported: false }}
        onSetTray={vi.fn()} onSetAutostart={vi.fn()} onSendTest={vi.fn()} showBillNamesInReminders={false}
        onSetShowBillNamesInReminders={vi.fn()} />,
    ),
  );
const box = (name: string) => container.querySelector<HTMLInputElement>(`input[data-alert="${name}"]`)!;
const click = (name: string) => act(async () => box(name).click());
const phone = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)");

describe("optional alerts", () => {
  it("offers three, all off, whether or not bill reminders are on", async () => {
    await render();
    for (const name of ["budgets", "low_balance", "large_charges"]) expect(box(name).checked, name).toBe(false);
  });

  it("switches one on its own and checks straight away", async () => {
    await render();
    await click("low_balance");
    expect(invoke).toHaveBeenCalledWith("set_alert_settings", { budgets: false, lowBalance: true, largeCharges: false });
    expect(invoke).toHaveBeenCalledWith("check_alerts");
    expect(box("low_balance").checked).toBe(true);
    expect(box("budgets").checked).toBe(false);
    expect(invoke).not.toHaveBeenCalledWith("phone_allow_notifications");
  });

  it("asks a phone for permission first and stays off when refused", async () => {
    phone();
    allowed = false;
    await render();
    await click("budgets");
    expect(box("budgets").checked).toBe(false);
    expect(invoke).not.toHaveBeenCalledWith("set_alert_settings", expect.anything());
    expect(container.querySelector("[role=alert]")?.textContent).toContain("iPhone Settings");
  });

  it("says that a phone can only check while the app is in use", async () => {
    phone();
    await render();
    expect(container.textContent).toContain("while you use Vault Spend");
  });
});
