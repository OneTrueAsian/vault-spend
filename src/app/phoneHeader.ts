/** How long scrolling has to be still before the top bar comes back. */
const RESTS_AFTER = 600;
/** Smaller moves than this are a finger settling, not a change of direction. */
const STEP = 8;
/** The bar stays put until the page has scrolled past its own height. */
const BAR = 53;

/** Slides the phone's top bar away while the page scrolls down, and brings it back on scrolling up or
 * once scrolling stops. Phone.css does the sliding. Returns the function that stops watching. */
export function hideHeaderWhileScrolling(): () => void {
  const root = document.documentElement;
  const last = new WeakMap<Element, number>();
  let resting: ReturnType<typeof setTimeout> | undefined;
  const show = () => root.removeAttribute("data-header-hidden");

  const onScroll = (event: Event) => {
    const scroller = event.target;
    if (!(scroller instanceof Element) || !scroller.closest(".main")) return;
    const top = scroller.scrollTop;
    const moved = top - (last.get(scroller) ?? 0);
    if (top <= BAR || moved <= -STEP) show();
    else if (moved >= STEP) root.setAttribute("data-header-hidden", "");
    last.set(scroller, top);
    clearTimeout(resting);
    resting = setTimeout(show, RESTS_AFTER);
  };

  // Scroll events don't bubble, so this listens on the way down.
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    document.removeEventListener("scroll", onScroll, { capture: true });
    clearTimeout(resting);
    show();
  };
}
