/** iPadOS reports itself as a Mac, so a touch screen settles it. */
export function isPhone(agent = navigator.userAgent, touches = navigator.maxTouchPoints): boolean {
  return /iPhone|iPad|Android/.test(agent) || (/Macintosh/.test(agent) && touches > 1);
}
