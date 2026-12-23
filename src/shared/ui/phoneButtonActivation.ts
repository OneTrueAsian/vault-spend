import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { isPhone } from "../lib/isPhone";

/** Activate mirrored phone buttons on release, consuming the compatibility click even if the
 * action removes the button and the browser sends that click to the content underneath. */
export function phoneButtonActivation(action: () => void, phone = isPhone()) {
  return {
    onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
      if (phone && event.button === 0) event.preventDefault();
    },
    onPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
      if (!phone || event.button !== 0 || event.isPrimary === false) return;
      event.preventDefault();
      const document = event.currentTarget.ownerDocument;
      const consumeClick = (click: globalThis.MouseEvent) => {
        click.preventDefault();
        click.stopImmediatePropagation();
        cleanup();
      };
      const cleanup = () => {
        document.removeEventListener("click", consumeClick, true);
        document.removeEventListener("pointerdown", cleanup, true);
        document.removeEventListener("keydown", cleanup, true);
        clearTimeout(timeout);
      };
      const timeout = setTimeout(cleanup, 500);
      document.addEventListener("click", consumeClick, true);
      // Mirroring can retarget and translate the compatibility click. A new input sequence,
      // rather than matching coordinates, distinguishes a separate user action.
      document.addEventListener("pointerdown", cleanup, true);
      document.addEventListener("keydown", cleanup, true);
      action();
    },
    onClick(_event: ReactMouseEvent<HTMLButtonElement>) {
      // Keyboard, assistive technology, and ordinary desktop clicks still work.
      action();
    },
  };
}
