// @vitest-environment jsdom
// The phone app leaves out what only means something on a computer, and offers bill reminders as
// phone notifications instead of a tray icon.
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BackgroundRemindersSection } from "./BackgroundRemindersSection";
import { DataSection } from "./DataSection";
import { AutoLockSettings } from "../profiles/AutoLockSettings";
import { searchSettings, visibleSettings } from "../../shared/lib/settingsIndex";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn(async (_command: string) => true as unknown) }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  invoke.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const render = (element: ReactElement) => act(async () => root.render(element));
const nothing = () => undefined;

const reminders = (onSetTray: (on: boolean) => void, on = false) => (
  <BackgroundRemindersSection
    settings={{ tray_enabled: on, autostart_enabled: false, autostart_supported: false }}
    onSetTray={onSetTray}
    onSetAutostart={nothing}
    onSendTest={nothing}
    showBillNamesInReminders={false}
    onSetShowBillNamesInReminders={nothing}
  />
);

test("reminders are phone notifications, with no tray or sign-in options", async () => {
  await render(reminders(nothing));
  expect(container.textContent).toContain("Bill reminders");
  expect(container.textContent).toContain("Remind me about bills");
  expect(container.textContent).not.toMatch(/tray|sign in|close the window/i);
});

test("turning reminders on asks for permission first, then saves and schedules them", async () => {
  const onSetTray = vi.fn();
  await render(reminders(onSetTray));
  await act(async () => container.querySelector<HTMLInputElement>("[data-tray-toggle]")!.click());
  expect(invoke).toHaveBeenCalledWith("phone_allow_notifications");
  expect(onSetTray).toHaveBeenCalledWith(true);
});

test("refusing permission leaves reminders off and says how to allow them", async () => {
  // The section also reads the alert switches, so refuse the permission question by name.
  invoke.mockImplementation(async (command: string) => command !== "phone_allow_notifications");
  const onSetTray = vi.fn();
  await render(reminders(onSetTray));
  await act(async () => container.querySelector<HTMLInputElement>("[data-tray-toggle]")!.click());
  expect(onSetTray).not.toHaveBeenCalled();
  expect(container.querySelector("[role=alert]")?.textContent).toContain("iPhone Settings");
});

test("the data card keeps only what works on a phone", async () => {
  // The phone's own profile, not the computer's copy.
  invoke.mockResolvedValue(false);
  await render(
    <DataSection dataFileLocation="/var/mobile/x.db" onRelocateDataFile={nothing} onExportDatabase={nothing} onUseExistingDataFile={nothing}
      backups={[]} onCreateBackupNow={nothing} onRestoreBackup={nothing} copyDir={null} onSetCopyDir={nothing} onBrowseCopyDir={nothing}
      onDownloadSetupTemplate={nothing} onImportSetupData={nothing} isProtected={false} />,
  );
  expect(container.textContent).toContain("Export a copy");
  expect(container.textContent).toContain("Back up now");
  expect(container.textContent).not.toMatch(/Move data file|Use existing file|\/var\/mobile|Second copy/);
});

test("search and quick settings never point at a setting the phone doesn't have", () => {
  const ids = visibleSettings().map((entry) => entry.id);
  for (const id of ["folder-imports", "backup-copy", "start-when-i-sign-in"]) expect(ids).not.toContain(id);
  expect(searchSettings("tray")).toEqual([]);
  expect(searchSettings("remind")[0].entry.label).toBe("Remind me about bills");
  expect(visibleSettings(false).map((entry) => entry.id)).toContain("folder-imports");
});

test("automatic locking offers no tray, window or Windows options", async () => {
  await render(<AutoLockSettings enabled />);
  expect(container.textContent).toContain("Lock after inactivity");
  expect(container.textContent).not.toMatch(/tray|window/i);
});
