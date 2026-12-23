// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { applyPhoneLayout } from "./phoneLayout";
import { useSidebarOverlay } from "./useSidebarOverlay";
import { ProfileSwitcher } from "../features/profiles/ProfileSwitcher";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const profiles = [
  { id: "a", name: "First", is_active: true },
  { id: "b", name: "Second", is_active: false },
] as Parameters<typeof ProfileSwitcher>[0]["profiles"];

function fire(target: Element, type: string, x: number, y: number) {
  act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y })));
}

/** The order recorded on an iPhone under iPhone Mirroring: every real tap is interleaved with a
 * mouse press, release and click on the page itself at (-1, -1). */
function mirroredTap(target: Element) {
  const page = document.documentElement;
  fire(target, "pointerdown", 149, 139);
  fire(page, "mousedown", -1, -1);
  fire(target, "pointerup", 149, 139);
  fire(page, "pointerup", -1, -1);
  fire(page, "mouseup", -1, -1);
  fire(page, "click", -1, -1);
  fire(target, "mousedown", 149, 139);
  fire(target, "mouseup", 149, 139);
  fire(target, "click", 149, 139);
}

test("a mirrored tap keeps the menu open and works the profile list; a real outside press still closes it", () => {
  applyPhoneLayout(true);
  const switchTo = vi.fn();
  let expanded = false;
  let open = () => {};
  function Harness() {
    const ref = useRef<HTMLElement>(null);
    const overlay = useSidebarOverlay(ref);
    expanded = overlay.expanded;
    open = () => overlay.setExpanded(true);
    return (
      <>
        <aside ref={ref}>
          <ProfileSwitcher profiles={profiles} onSwitchProfile={switchTo} onManageProfiles={() => {}} />
        </aside>
        <main>Page</main>
      </>
    );
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<Harness />));
  try {
    act(() => open());
    mirroredTap(container.querySelector(".profile-switcher-toggle")!);
    expect(expanded).toBe(true);
    const options = container.querySelectorAll(".profile-switcher-option");
    expect(options).toHaveLength(2);
    mirroredTap(options[1]);
    expect(switchTo).toHaveBeenCalledExactlyOnceWith("b");
    expect(expanded).toBe(true);
    fire(container.querySelector("main")!, "mousedown", 350, 400);
    expect(expanded).toBe(false);
  } finally {
    act(() => root.unmount());
    container.remove();
  }
});

// Hiding the press from the app is not enough: left uncancelled it still takes focus off whatever
// has it, and the settings list closes on losing focus before the tapped choice registers.
test("the phantom press is cancelled so it cannot move focus; a real press is left alone", () => {
  applyPhoneLayout(true);
  const press = (target: Element, x: number, y: number) =>
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x, clientY: y }));
  expect(press(document.documentElement, -1, -1)).toBe(false);
  expect(press(document.body, 149, 139)).toBe(true);
});
