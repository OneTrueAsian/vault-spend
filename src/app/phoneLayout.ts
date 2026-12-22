import "./Phone.css";
import { stackWideTables } from "./phoneTables";
import { hideHeaderWhileScrolling } from "./phoneHeader";
import { isPhone } from "../mobile/PhoneConnection";

/** Use the phone's natural display size so text and touch targets aren't shrunk. A fixed
 * scale also stops iOS zooming in when a text box is tapped, which it never zooms back out of. */
const SCALE = 1;

/** On a phone the sidebar's toggle opens the whole menu, not just the names beside the icons. */
export function sidebarToggleName(open: boolean, phone = isPhone()): string {
  if (phone) return open ? "Close menu" : "Open menu";
  return open ? "Hide names" : "Show names";
}

/** iOS draws the keyboard over the page and slides the whole app up to compensate, which puts content
 * behind the clock. Shrinking the app to the space above the keyboard leaves nothing to slide. */
export function followKeyboard(viewport: VisualViewport | null = window.visualViewport): void {
  if (!viewport) return;
  const root = document.documentElement;
  // The keyboard only opens for these. Without one in use, a shorter visible area is just the status
  // bar and home indicator, and moving the page then would stop the person scrolling it.
  const typing = () =>
    document.activeElement?.matches(
      "textarea, [contenteditable='true'], input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit'])",
    ) ?? false;
  // The window can shrink along with the visible area, so it is measured against the tallest it has
  // been at this width.
  const tallest = new Map<number, number>();
  const fullHeight = () => {
    const height = Math.max(window.innerHeight, tallest.get(window.innerWidth) ?? 0);
    tallest.set(window.innerWidth, height);
    return height;
  };
  fullHeight();
  const update = () => {
    const full = fullHeight();
    // Less than this is a toolbar coming or going, not a keyboard.
    if (!typing() || full - viewport.height < 100) {
      root.style.removeProperty("--visible-height");
      return;
    }
    root.style.setProperty("--visible-height", `${viewport.height}px`);
    window.scrollTo(0, 0);
  };
  viewport.addEventListener("resize", () => {
    update();
    if (typing()) document.activeElement?.scrollIntoView?.({ block: "nearest" });
  });
  viewport.addEventListener("scroll", update);
}

/** iPhone Mirroring wraps each tap in a mouse press, release and click on the page itself at
 * (-1, -1). Left alone they read as a press outside whatever is open, closing menus mid-tap. */
function isMirroringPhantom(event: MouseEvent): boolean {
  return event.clientX < 0 && event.clientY < 0 && event.target === document.documentElement;
}

function dropPhantom(event: Event): void {
  if (!isMirroringPhantom(event as MouseEvent)) return;
  // Cancelling also stops the press taking focus away, which closes lists that close on blur.
  event.preventDefault();
  event.stopImmediatePropagation();
}

export function applyPhoneLayout(phone = isPhone()): void {
  if (!phone) return;
  document.documentElement.dataset.phone = "true";
  followKeyboard();
  stackWideTables(document.body);
  hideHeaderWhileScrolling();
  // On the window in the capture phase, so no menu or dialog hears them first.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
    window.addEventListener(type, dropPhantom, true);
  }
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute("content", `initial-scale=${SCALE}, minimum-scale=${SCALE}, maximum-scale=${SCALE}, viewport-fit=cover`);
}
