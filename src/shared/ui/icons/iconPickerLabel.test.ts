import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

// A <label> passes hover and taps on to its first button, so a row of icon buttons inside one keeps the
// first icon lit whatever is chosen, and tapping the row's heading would choose it.
const screens = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? screens(join(dir, e.name)) : e.name.endsWith(".tsx") && !e.name.endsWith(".test.tsx") ? [join(dir, e.name)] : [],
  );

test("no icon picker sits inside a label", () => {
  const wrapped = screens("src").filter((file) =>
    (readFileSync(file, "utf8").match(/<label\b[\s\S]*?<\/label>/g) ?? []).some((label) => /<\w*IconPicker\b/.test(label)),
  );
  expect(wrapped).toEqual([]);
});
