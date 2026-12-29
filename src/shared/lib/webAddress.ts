/** A page a browser may be sent to: http or https with a host, and nothing hidden in it. Mirrors the core's check. */
export function isWebAddress(url: string): boolean {
  return /^https?:\/\/[^\s/?#]+[^\s]*$/i.test(url);
}
