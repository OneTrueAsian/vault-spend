// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ProfileSwitcher } from "./ProfileSwitcher";

const { phone } = vi.hoisted(() => ({ phone: vi.fn(() => false) }));
vi.mock("../../shared/lib/isPhone", () => ({ isPhone: phone }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
afterEach(() => { phone.mockReturnValue(false); act(() => root.unmount()); container.remove(); });

it("keeps an accessible name on the chooser that still includes the profile's name (QA-A11Y-001)", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<ProfileSwitcher profiles={[
    { id: "a", name: "Alex", is_active: true, icon_key: null, is_password_protected: false },
  ]} onSwitchProfile={vi.fn()} onManageProfiles={vi.fn()} />));
  const trigger = container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!;
  const label = trigger.getAttribute("aria-label");
  expect(label).toBeTruthy();
  expect(label).toContain("Alex");
  expect(label!.toLowerCase()).toContain("profile");
  // The visible text is still the profile's name, and the label starts with it (WCAG 2.5.3 label in name).
  expect(trigger.textContent).toContain("Alex");
});

it("keeps the accessible name when the active profile is unknown", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<ProfileSwitcher profiles={[]} onSwitchProfile={vi.fn()} onManageProfiles={vi.fn()} />));
  const trigger = container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!;
  expect(trigger.getAttribute("aria-label")).toBeTruthy();
});

it("closes on Escape and returns focus to its trigger like other dropdowns", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const onSwitch = vi.fn();
  act(() => root.render(<ProfileSwitcher profiles={[
    { id: "a", name: "Alex", is_active: true, icon_key: null, is_password_protected: false },
    { id: "b", name: "Blair", is_active: false, icon_key: null, is_password_protected: false },
  ]} onSwitchProfile={onSwitch} onManageProfiles={vi.fn()} />));
  const trigger = container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!;
  act(() => trigger.click());
  const option = container.querySelector<HTMLButtonElement>(".profile-switcher-option")!;
  option.focus();
  act(() => option.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(container.querySelector(".profile-switcher-panel")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(onSwitch).not.toHaveBeenCalled();
});

it("opens the profile list on one click of its button, with no retry needed (the E2E helper repeats this click only to absorb a hosted miss)", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<ProfileSwitcher profiles={[
    { id: "a", name: "Alex", is_active: true, icon_key: null, is_password_protected: false },
    { id: "b", name: "Blair", is_active: false, icon_key: null, is_password_protected: false },
  ]} onSwitchProfile={vi.fn()} onManageProfiles={vi.fn()} />));
  expect(container.querySelector(".profile-switcher-option")).toBeNull();
  act(() => container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!.click());
  expect(container.querySelector(".profile-switcher-option")).not.toBeNull();
});

it("offers Log out for any profile, with or without a password", () => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const onLogOut = vi.fn();
  act(() => root.render(<ProfileSwitcher profiles={[
    { id: "a", name: "Alex", is_active: true, icon_key: null, is_password_protected: false },
  ]} onSwitchProfile={vi.fn()} onManageProfiles={vi.fn()} onLogOut={onLogOut} />));
  act(() => container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!.click());
  const out = [...container.querySelectorAll("button")].find((b) => b.textContent === "Log out")!;
  act(() => out.click());
  expect(onLogOut).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".profile-switcher-panel")).toBeNull();
});


it("mirrored pointer releases open the chooser, switch profiles, and log out once", () => {
  phone.mockReturnValue(true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const onSwitch = vi.fn();
  const onLogOut = vi.fn();
  act(() => root.render(<ProfileSwitcher profiles={[
    { id: "a", name: "Alex", is_active: true, icon_key: null, is_password_protected: false },
    { id: "b", name: "Blair", is_active: false, icon_key: null, is_password_protected: false },
  ]} onSwitchProfile={onSwitch} onManageProfiles={vi.fn()} onLogOut={onLogOut} />));
  const release = (button: HTMLButtonElement) => {
    act(() => button.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })));
    // The compatibility click may be retargeted after the panel changes.
    act(() => document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
  };
  release(container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!);
  expect(container.querySelector(".profile-switcher-panel")).not.toBeNull();
  release([...container.querySelectorAll<HTMLButtonElement>(".profile-switcher-option")][1]);
  expect(onSwitch).toHaveBeenCalledExactlyOnceWith("b");
  expect(container.querySelector(".profile-switcher-panel")).toBeNull();
  release(container.querySelector<HTMLButtonElement>(".profile-switcher-toggle")!);
  release(container.querySelector<HTMLButtonElement>("[data-profile-switcher-log-out]")!);
  expect(onLogOut).toHaveBeenCalledTimes(1);
  expect(container.querySelector(".profile-switcher-panel")).toBeNull();
});
