import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Shared open/close plumbing for a toggle-button + panel popover (the
 * account/member filter dropdowns, "More filters") — before this, all
 * three were the same `useState`/`useRef`/outside-click `useEffect`
 * copy-pasted three times, and none of them closed on Escape even though
 * every real dialog in the app does (`Modal.tsx`'s `ModalShell`) —  a
 * user has no way to tell these are a different component family from the
 * outside, so Escape silently doing nothing here reads as a bug, not a
 * deliberate difference. Closes on an outside click (as before) or
 * Escape (new), and on Escape specifically returns focus to the trigger
 * button — the same "give focus somewhere sane" contract `ModalShell`
 * already honors — since an outside click already moves focus somewhere
 * the user chose on purpose. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const panel = rootRef.current?.querySelector<HTMLElement>(
      ".account-filter-panel, .profile-switcher-panel, .bucket-contribute-panel",
    );
    if (!panel) return;

    function placePanel() {
      const trigger = triggerRef.current?.getBoundingClientRect();
      if (!trigger || trigger.height === 0 || !panel) return;
      // Measure the normal CSS size first; all offsets remain relative to the
      // existing container, including Transparent's backdrop-filter containers.
      for (const property of ["left", "right", "top", "bottom", "max-height"]) panel.style.removeProperty(property);
      const topEdge = 8;
      // A `position: fixed` panel (the profile menu beside the icon-only sidebar) opens level with
      // its trigger, in window coordinates: its top at the trigger's top or, short of room below,
      // its bottom at the trigger's bottom.
      const fixed = getComputedStyle(panel).position === "fixed";
      const below = Math.max(0, window.innerHeight - (fixed ? trigger.top : trigger.bottom) - 12);
      const above = Math.max(0, (fixed ? trigger.bottom : trigger.top) - topEdge - 12);
      const wanted = Math.min(panel.scrollHeight + 2, parseFloat(getComputedStyle(panel).maxHeight) || 340);
      const useAbove = (below < wanted && above > below) ||
        (panel.classList.contains("bucket-contribute-panel") && above >= wanted);
      if (fixed) {
        panel.style.top = useAbove ? "auto" : `${trigger.top}px`;
        panel.style.bottom = useAbove ? `${window.innerHeight - trigger.bottom}px` : "auto";
      } else {
        panel.style.top = useAbove ? "auto" : "calc(100% + 6px)";
        panel.style.bottom = useAbove ? "calc(100% + 6px)" : "auto";
      }
      panel.style.maxHeight = `${Math.min(wanted, useAbove ? above : below)}px`;
      const rect = panel.getBoundingClientRect();
      // VS-55: an ordinary panel stays inside the area that scrolls or clips it (the main area ends at its
      // scrollbar, short of the window edge); a fixed panel, and one with no such area, inside the window.
      let leftEdge = 0, rightEdge = window.innerWidth;
      for (let el = fixed ? null : panel.parentElement; el && el !== document.body; el = el.parentElement) {
        if (getComputedStyle(el).overflowX === "visible") continue;
        const box = el.getBoundingClientRect();
        leftEdge = Math.max(leftEdge, box.left + el.clientLeft);
        rightEdge = Math.min(rightEdge, box.left + el.clientLeft + el.clientWidth);
        break;
      }
      const shift = rect.left < leftEdge + 8 ? leftEdge + 8 - rect.left : Math.min(0, rightEdge - 8 - rect.right);
      if (shift) {
        panel.style.left = `${panel.offsetLeft + shift}px`;
        panel.style.right = "auto";
      }
    }
    function onScroll(event: Event) {
      if (event.target instanceof Node && panel?.contains(event.target)) return;
      placePanel();
    }
    placePanel();
    // The panel's height is fitted to its contents when it opens; contents that change while it is
    // open (More filters' Clear all row appears once a filter is set) fit it again, or the new row
    // would push the last field into a scroll. Only added or removed nodes and text count: the
    // panel's own style changes, made here, don't.
    const contents = new MutationObserver(placePanel);
    contents.observe(panel, { childList: true, subtree: true, characterData: true });
    // The toolbar around the trigger counts too (VS-158): a label beside it that changes ("Filters (1 applied)")
    // can rewrap the toolbar and move the trigger, and the panel follows it.
    const toolbar = rootRef.current?.parentElement;
    if (toolbar) contents.observe(toolbar, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", placePanel);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      contents.disconnect();
      window.removeEventListener("resize", placePanel);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A date or month calendar open inside the panel owns this Escape: it closes first, the panel later.
      if (rootRef.current?.querySelector(".calendar-popover")) return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    // The panel floats over the page, so Tab must not carry focus to a control hidden behind it: close when
    // focus leaves (leaving focus where it went). A menu opened from inside the panel is drawn outside the
    // panel's own box, so focus in a menu or list does not count as leaving.
    function handleFocusIn(e: FocusEvent) {
      const target = e.target;
      if (!(target instanceof Element) || !rootRef.current || rootRef.current.contains(target)) return;
      if (target.closest('[role="menu"], [role="listbox"]')) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [open]);

  return { open, setOpen, rootRef, triggerRef };
}
