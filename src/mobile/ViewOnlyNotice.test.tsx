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
  invoke.mockResolvedValue("2026-12-08 20:15:00");
  await act(async () => root.render(<ViewOnlyNotice />));
  expect(container.textContent).toContain("View only");
  expect(container.textContent).toContain("Dec 8");
});

test("the phone's own data shows no notice", async () => {
  invoke.mockResolvedValue(null);
  await act(async () => root.render(<ViewOnlyNotice />));
  expect(container.textContent).toBe("");
});

test("a refused change is explained in plain words", () => {
  expect(errorMessage("attempt to write a readonly database")).toBe(
    "This is a view-only copy from your computer. Make changes on your computer, then get your data again.",
  );
});
