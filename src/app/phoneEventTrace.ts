// TEMPORARY diagnostic for the iPhone Mirroring menu failure. Not for commit.
// Shows recent input events on screen; records element tags and classes only, never page text.
const lines: string[] = [];

function describe(node: EventTarget | null): string {
  if (!(node instanceof Element)) return node === window ? "window" : node ? "doc" : "-";
  const name = node.getAttribute("data-tab") ?? node.classList[0] ?? "";
  return `${node.tagName.toLowerCase()}${name ? `.${name}` : ""}`;
}

export function startPhoneEventTrace(): void {
  const panel = document.createElement("pre");
  panel.style.cssText =
    "position:fixed;left:4px;right:4px;bottom:4px;margin:0;padding:4px;z-index:2147483647;pointer-events:none;" +
    "font:9px/1.25 ui-monospace,monospace;background:rgba(0,0,0,.85);color:#7CFC00;white-space:pre;overflow:hidden";
  document.body.appendChild(panel);
  const start = performance.now();
  const add = (text: string) => {
    lines.push(`${Math.round(performance.now() - start)} ${text}`);
    if (lines.length > 26) lines.shift();
    panel.textContent = lines.join("\n");
  };
  const record = (event: Event) => {
    let detail = describe(event.target);
    const point = event instanceof MouseEvent ? event : (window.TouchEvent && event instanceof TouchEvent ? event.changedTouches[0] : null);
    if (point) {
      detail += ` ${Math.round(point.clientX)},${Math.round(point.clientY)} hit=${describe(document.elementFromPoint(point.clientX, point.clientY))}`;
    }
    if (event instanceof PointerEvent) detail += ` ${event.pointerType} b${event.button}`;
    if (event instanceof FocusEvent) detail += ` rel=${describe(event.relatedTarget)}`;
    add(`${event.type} ${detail}`);
  };
  for (const type of ["pointerdown", "pointerup", "pointercancel", "touchstart", "touchend", "mousedown", "mouseup", "click", "focusin", "focusout"]) {
    window.addEventListener(type, record, { capture: true, passive: true });
  }
  let shell = "";
  new MutationObserver(() => {
    const next = `menu=${document.querySelector(".app-shell.sidebar-expanded") ? 1 : 0} list=${document.querySelector(".profile-switcher-panel") ? 1 : 0}`;
    if (next !== shell) add(`STATE ${(shell = next)} scrollY=${Math.round(window.scrollY)} vvTop=${Math.round(window.visualViewport?.offsetTop ?? 0)}`);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
}
