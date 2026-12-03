import { useRef, type FocusEvent } from "react";

/** A folded group must not hide the control that holds keyboard focus when the window narrows.
 * Spread `props` on the group; `focused()` says whether focus is inside it right now. */
export function useKeepOpenWhileFocused() {
  const inside = useRef(false);
  return {
    focused: () => inside.current,
    props: {
      onFocus: () => {
        inside.current = true;
      },
      onBlur: (e: FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) inside.current = false;
      },
    },
  };
}
