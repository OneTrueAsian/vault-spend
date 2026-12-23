import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// jsdom lays nothing out, so this only guards the rule; the dialog itself is checked in the app.
it("lets a dialog's buttons wrap, so none is cut off (UAT D18)", () => {
  const css = readFileSync("src/shared/ui/Modal.css", "utf8");
  expect(css.match(/^\.modal-actions \{[^}]*\}/m)![0]).toContain("flex-wrap: wrap");
});
