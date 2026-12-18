// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { ProfileSelector } from "../features/profiles/ProfileSelector";
import { ReportPrintActions } from "../features/reports/ReportPrintActions";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());

function text(node: React.ReactNode, phone: boolean): string {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(phone ? "iPhone" : "Windows");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(node));
  const found = [...container.querySelectorAll("button")].map((button) => button.textContent).join("|");
  act(() => root.unmount());
  container.remove();
  return found;
}

const chooser = (
  <ProfileSelector profiles={[{ id: "a", name: "Alex", icon_key: null, is_password_protected: false }]} lastUsedId={null} onResolved={() => {}} />
);
const reports = <ReportPrintActions onExportCsv={() => {}} onPrint={() => {}} />;

test("the phone's profile chooser only opens and adds; Rename and Delete stay in Settings", () => {
  expect(text(chooser, true)).not.toMatch(/Rename|Delete/);
  expect(text(chooser, true)).toContain("Alex");
  expect(text(chooser, false)).toMatch(/Rename\|Delete/);
});

test("the phone's Reports page has no export or print buttons", () => {
  expect(text(reports, true)).toBe("");
  expect(text(reports, false)).toBe("Export CSV|Print / Save as PDF");
});
