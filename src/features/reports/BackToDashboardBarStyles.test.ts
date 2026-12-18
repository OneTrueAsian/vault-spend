import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Back to Dashboard bar styles (VS-120)", () => {
  it("stays at the top while the page scrolls, on a solid background, and keeps jumped-to content below it", () => {
    const css = readFileSync(new URL("./BackToDashboardBar.css", import.meta.url), "utf8");
    expect(css).toMatch(/\[data-dashboard-return\] \{[^}]*position: sticky; top: 0;/);
    expect(css).toMatch(/\[data-dashboard-return\] \{[^}]*var\(--status-base\)/);
    expect(css).toMatch(/\.main:has\(\[data-dashboard-return\]\) \{ scroll-padding-top: 64px; \}/);
  });
});
