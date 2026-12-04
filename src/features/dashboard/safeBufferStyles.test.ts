import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Safe to spend buffer slider must stretch across its row, with the amount at the far end (as in the redesign demo).
// An older `.safe-buffer { display: inline-flex }` rule in Transactions.css once shrank the row to its contents, leaving
// a short track. jsdom cannot measure layout, so this guards the cause: one definition of the row, and it stretches.
function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

describe("Safe to spend buffer row styles", () => {
  const sources = cssFiles("src").map((path) => ({ path, text: readFileSync(path, "utf8") }));

  it("defines the row once, as a block-level flex row", () => {
    const definitions = sources.filter((s) => /^\.safe-buffer\s*\{/m.test(s.text));
    expect(definitions.map((s) => s.path.replace(/\\/g, "/"))).toEqual(["src/features/dashboard/DashboardCards.css"]);
    expect(definitions[0].text).toMatch(/^\.safe-buffer\s*\{[^}]*display:\s*flex;/m);
  });

  it("lets the slider grow and gives no other rule a fixed width for it", () => {
    const own = sources.find((s) => s.path.replace(/\\/g, "/") === "src/features/dashboard/DashboardCards.css")!.text;
    expect(own).toMatch(/\.safe-buffer input\[type="range"\]\s*\{[^}]*flex:\s*1/);
    expect(sources.filter((s) => /\.safe-buffer input\s*\{/.test(s.text))).toEqual([]);
  });
});
