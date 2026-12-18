// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { phoneButtonActivation } from "./phoneButtonActivation";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("a mirrored release that removes a menu cannot click the page underneath", () => {
    const navigate = vi.fn();
    const underneath = vi.fn();
    function Harness() {
        const [open, setOpen] = useState(true);
        return open ? <button {...phoneButtonActivation(() => { navigate(); setOpen(false); }, true)}>Menu option</button>
            : <button onClick={underneath}>Page underneath</button>;
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<Harness />));
    try {
        act(() => container.querySelector("button")!.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0, clientX: 60, clientY: 120 })));
        expect(navigate).toHaveBeenCalledTimes(1);
        act(() => container.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1, clientX: 260, clientY: 500 })));
        expect(underneath).not.toHaveBeenCalled();
        act(() => container.querySelector("button")!.click());
        expect(underneath).toHaveBeenCalledTimes(1);
    } finally {
        act(() => root.unmount());
        container.remove();
    }
});

test.each(["pointerdown", "keydown"])("a new %s input does not get swallowed when no compatibility click arrives", (eventName) => {
    const activate = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<button {...phoneButtonActivation(activate, true)}>Choose profile</button>));
    try {
        const button = container.querySelector("button")!;
        act(() => button.dispatchEvent(new MouseEvent("pointerup", { bubbles: true, button: 0 })));
        expect(activate).toHaveBeenCalledTimes(1);
        act(() => document.dispatchEvent(new Event(eventName, { bubbles: true })));
        act(() => button.click());
        expect(activate).toHaveBeenCalledTimes(2);
    } finally {
        act(() => root.unmount());
        container.remove();
    }
});
