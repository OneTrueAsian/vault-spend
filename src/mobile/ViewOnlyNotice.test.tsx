// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ViewOnlyNotice } from "./ViewOnlyNotice";
import { errorMessage } from "../shared/lib/errorMessage";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

test("a copy from the computer says it is view only and how old it is", async () => {
  invoke.mockImplementation(async (command: string) => (command === "phone_copy_date" ? "2026-12-08 20:15:00" : false));
  await act(async () => root.render(<ViewOnlyNotice />));
  expect(container.textContent).toContain("View only");
  expect(container.textContent).toContain("Dec 8");
});

test("the phone's own data shows no notice", async () => {
  invoke.mockImplementation(async (command: string) => (command === "phone_copy_date" ? null : false));
  await act(async () => root.render(<ViewOnlyNotice />));
  expect(container.textContent).toBe("");
});

test("a copy that sends changes back says so instead of view only", async () => {
  invoke.mockImplementation(async (command: string) => (command === "phone_copy_date" ? null : true));
  await act(async () => root.render(<ViewOnlyNotice />));
  expect(container.textContent).toContain("Changes made here go to your computer when you sync");
  expect(container.textContent).not.toContain("View only");
});

test("a refused change is explained in plain words", () => {
  expect(errorMessage("attempt to write a readonly database")).toBe(
    "This can't be changed on this phone yet. Make the change on your computer, then sync.",
  );
});

// The full sentence took three lines on every page; a phone shows a badge and opens it on a tap.
test.each([
  ["a copy that sends changes back", true, "From your computer"],
  ["a view-only copy", false, "View only · Dec 8"],
])("%s shows only a short badge until it is tapped", async (_name, sends, badge) => {
  invoke.mockImplementation(async (command: string) => (command === "phone_copy_date" ? "2026-12-08 20:15:00" : sends));
  await act(async () => root.render(<ViewOnlyNotice />));
  const details = container.querySelector("details")!;
  expect(details.open).toBe(false);
  expect(details.querySelector("summary")!.textContent).toContain(badge);
  expect(details.querySelector("summary")!.textContent!.length).toBeLessThan(40);
});
