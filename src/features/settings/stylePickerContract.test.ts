import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Redesign guard: the style picker stays exactly as production has it (owner decision, 28 Nov 2026).
// Default, Futuristic with a glow colour and a neon intensity control, and Retro. Nothing is added or dropped.
const source = readFileSync(new URL("./AppearanceSection.tsx", import.meta.url), "utf8");

describe("the style picker keeps its production choices", () => {
  it("offers exactly Default, Futuristic and Retro", () => {
    const labels = [...source.matchAll(/^\s{4}label: "([^"]+)",$/gm)].map((m) => m[1]);
    expect(labels.slice(0, 3)).toEqual(["Default", "Futuristic", "Retro"]);
    expect([...source.matchAll(/^\s{4}id: "(transparent|futuristic|retro)",$/gm)].map((m) => m[1])).toEqual(["transparent", "futuristic", "retro"]);
  });

  it("keeps the three glow colours and the neon intensity control for Futuristic", () => {
    for (const label of ["Ion Cyan", "Rebel Pink", "Ultraviolet"]) expect(source).toContain(`label: "${label}"`);
    expect(source).toContain('aria-label="Accent color"');
    expect(source).toContain("neon-intensity");
    expect(source).toContain('themeStyle === "futuristic"');
  });
});
