// feature345 is split into parts so each fits well inside the runner's 60 second limit. The parts together must still run every section once.
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { SECTIONS } from "./csvImportQa.mjs";

describe("feature345 parts", () => {
  it("run every section of the CSV import checks exactly once between them", () => {
    const parts = fs.readdirSync("e2e").filter(name => /^feature345_.*\.mjs$/.test(name));
    const run = parts.flatMap(name => JSON.parse(fs.readFileSync(`e2e/${name}`, "utf8").match(/runCsvImportQa\((\[[^\]]*\])\)/)[1]));
    expect(parts).toHaveLength(3);
    expect(run.sort()).toEqual(Object.keys(SECTIONS).sort());
  });
});
