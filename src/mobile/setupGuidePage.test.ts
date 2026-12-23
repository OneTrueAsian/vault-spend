// @vitest-environment jsdom
// The certificate page a phone opens from the setup code (served by src-tauri/src/mobile/bootstrap.rs), run as shipped.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { SETUP_PHASE_LABEL } from "./mobileSetupPhases";

const dir = join(__dirname, "..", "..", "src-tauri", "src", "mobile", "setup");
const html = readFileSync(join(dir, "index.html"), "utf8");
const script = readFileSync(join(dir, "guide.js"), "utf8");
const body = /<body>([\s\S]*)<script/.exec(html)![1];
const text = () => document.getElementById("guide")!.textContent!;

beforeEach(() => {
  document.body.innerHTML = body;
  new Function(script)();
});

function walk() {
  const seen: { phase: string; title: string }[] = [];
  const total = Number(/Step 1 of (\d+)/.exec(text())![1]);
  for (let i = 0; i < total; i++) {
    const header = document.querySelector("#guide .small")!.textContent!;
    expect(header).toContain(`Step ${i + 1} of ${total}`);
    expect(text()).toContain("On your computer you should see:");
    seen.push({ phase: header.split(" · ")[0], title: document.querySelector("#guide h2")!.textContent! });
    const verified = document.querySelector<HTMLInputElement>("#verified");
    if (verified) verified.click();
    document.getElementById("next")!.click();
  }
  return seen;
}

test.each([["ios", 7], ["android", 6]])("the %s phone page names the phase and the computer hand-off on every step", (phone, count) => {
  document.getElementById(phone)!.click();
  const seen = walk();
  expect(seen).toHaveLength(count);
  expect(seen.map((s) => s.phase)).toEqual([SETUP_PHASE_LABEL.connect, ...Array(count - 1).fill(SETUP_PHASE_LABEL.certificate)]);
});
