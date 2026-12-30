import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Help: alerts answer", () => {
  it("has no garbled characters", () => {
    const source = readFileSync(resolve("src/HelpView.tsx"), "utf8");
    expect(source).toContain("Settings → Features");
    expect(source).not.toMatch(/â†|â€|â‚¬|Â£/);
  });
});
