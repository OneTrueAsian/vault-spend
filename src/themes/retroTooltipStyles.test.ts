import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./retro.css", import.meta.url), "utf8");

describe("Retro sidebar tab-name pop-out", () => {
  // The blanket square-corner rule lists *::after inside :is(), which is not valid there, so pseudo-elements keep their
  // own radius unless a rule names them.
  it("is square-cornered, like everything else in Retro", () => {
    expect(css).toMatch(/\[data-palette="retro"\] \.app-shell:not\(\.sidebar-expanded\) \.nav-item:is\(:hover, :focus-visible\)::after\s*\{[^}]*border-radius:\s*0/);
  });
});
