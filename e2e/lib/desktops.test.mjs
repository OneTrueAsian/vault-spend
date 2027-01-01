// --desktops=N: specs run on N separate Windows desktops from one queue; specs that need the real desktop run alone afterwards; every selected
// spec gets exactly one result, and a worker that dies never loses one. Workers here are fakes: no desktop or app is started.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { needsRealDesktop, parseDesktops, parseSkipRealDesktop, runOnDesktops } from "./desktops.mjs";

const sleep = ms => new Promise(r => setTimeout(r, ms));
const ok = name => ({ name, code: 0, output: "", durationMs: 1 });

/** Fake workers. `die` lists specs whose worker dies while running them. */
function fake({ die = [], codes = {}, failStart = [] } = {}) {
  const log = [], closed = [];
  const state = { active: 0, max: 0, realActive: false };
  const startWorker = async index => {
    if (failStart.includes(index)) throw new Error(`desktop ${index} would not open`);
    return {
      async run(name) {
        expect(state.realActive).toBe(false);
        state.active++; state.max = Math.max(state.max, state.active);
        log.push([index, name]);
        await sleep(5);
        state.active--;
        if (die.includes(name)) throw new Error("the worker exited");
        return { ...ok(name), code: codes[name] ?? 0 };
      },
      async close() { closed.push(index); },
    };
  };
  const runReal = async name => {
    expect(state.active).toBe(0);
    state.realActive = true; log.push(["real", name]); await sleep(5); state.realActive = false;
    return ok(name);
  };
  return { startWorker, runReal, log, closed, state };
}

describe("--desktops=N", () => {
  it("is 4 on Windows when no run mode is asked for, including for picked specs", () => {
    expect(parseDesktops(["node", "run-all.mjs"], "win32")).toBe(4);
    expect(parseDesktops(["--spec=75,77", "--keep-screens"], "win32")).toBe(4);
    expect(parseDesktops(["--desktops=1"], "win32")).toBe(1);
  });
  it.each(["--concurrency=1", "--concurrency=6", "--schedule=classified", "--shard=1/2", "--retry-failed"])("stays out of the way when %s asks for another mode", other => {
    expect(parseDesktops([other], "win32")).toBeUndefined();
  });
  it("is not the default off Windows", () => {
    expect(parseDesktops(["node", "run-all.mjs"], "linux")).toBeUndefined();
  });
  it.each(["--desktops", "--desktops=", "--desktops=0", "--desktops=1.5", "--desktops=a", "--desktops=9"])("refuses %s", arg => {
    expect(() => parseDesktops([arg])).toThrow(/--desktops/);
  });
  it.each(["--concurrency=1", "--schedule=classified", "--shard=1/2", "--retry-failed", "--retry-failed=2"])("refuses to combine with %s", other => {
    expect(() => parseDesktops(["--desktops=4", other])).toThrow(/cannot be combined/);
  });
});

describe("--skip-real-desktop", () => {
  it("is off unless asked for, and only means something in a desktops run", () => {
    expect(parseSkipRealDesktop(["--desktops=4"], "win32")).toBe(false);
    expect(parseSkipRealDesktop(["--skip-real-desktop"], "win32")).toBe(true);
    expect(() => parseSkipRealDesktop(["--skip-real-desktop", "--concurrency=1"], "win32")).toThrow(/needs a desktops run/);
    expect(() => parseSkipRealDesktop(["--skip-real-desktop"], "linux")).toThrow(/needs a desktops run/);
  });
});

describe("which specs need the real desktop", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vs-desktops-"));
  fs.mkdirSync(path.join(dir, "lib"));
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text);
  write("lib/focusWindow.mjs", "export const x = 1;\n");
  write("lib/viaHelper.mjs", 'import { x } from "./focusWindow.mjs";\n');
  write("feature1_direct.mjs", 'import { x } from "./lib/focusWindow.mjs";\n');
  write("feature2_indirect.mjs", 'await import("./lib/viaHelper.mjs");\n');
  write("feature3_plain.mjs", "// SendKeys and focusWindow are only words in this comment\n");

  it.each([["feature1_direct.mjs", true], ["feature2_indirect.mjs", true], ["feature3_plain.mjs", false]])("%s -> %s", (name, expected) => {
    expect(needsRealDesktop(path.join(dir, name))).toBe(expected);
  });
  it("in the real suite, is only 307", async () => {
    const { discoverSpecs } = await import("./specAudit.mjs");
    const found = discoverSpecs("e2e").filter(name => needsRealDesktop(path.join("e2e", name)));
    expect(found.map(n => Number(n.match(/\d+/)[0]))).toEqual([307]);
  });
});

describe("scheduling across desktops", () => {
  const specs = ["a", "b", "c", "d", "e", "f"];
  const run = (fakes, extra = {}) => runOnDesktops({ specs, realDesktop: new Set(), desktops: 3, ...fakes, ...extra });

  it("runs every spec once, at most one per desktop, longest first, and closes every worker", async () => {
    const fakes = fake();
    const results = await run(fakes, { durations: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 6 } });
    expect(results.map(r => r.name).sort()).toEqual(specs);
    expect(fakes.state.max).toBe(3);
    expect(fakes.log.slice(0, 3).map(([, n]) => n)).toEqual(["f", "e", "d"]);
    expect(fakes.closed.sort()).toEqual([1, 2, 3]);
  });
  it("runs real-desktop specs alone, after the desktops have finished", async () => {
    const fakes = fake();
    const results = await run(fakes, { realDesktop: new Set(["b", "e"]) });
    expect(fakes.log.slice(-2)).toEqual([["real", "b"], ["real", "e"]]);
    expect(results).toHaveLength(6);
  });
  it("reports a failing spec and carries on", async () => {
    const results = await run(fake({ codes: { c: 1 } }));
    expect(results.filter(r => r.code !== 0).map(r => r.name)).toEqual(["c"]);
    expect(results).toHaveLength(6);
  });
  it("fails the spec whose worker died, stops using that desktop, and runs the rest", async () => {
    const fakes = fake({ die: ["a"] });
    const results = await run(fakes);
    expect(results.map(r => r.name).sort()).toEqual(specs);
    const failed = results.filter(r => r.code !== 0);
    expect(failed.map(r => r.name)).toEqual(["a"]);
    expect(failed[0].output).toMatch(/the worker exited/);
    const dead = fakes.log.find(([, n]) => n === "a")[0];
    expect(fakes.log.filter(([i]) => i === dead)).toHaveLength(1);
  });
  it("fails every spec that could not start when no desktop is left, never dropping one", async () => {
    const results = await run(fake({ failStart: [1, 2, 3] }));
    expect(results.map(r => r.name).sort()).toEqual(specs);
    expect(results.every(r => r.code === 1 && r.notRun)).toBe(true);
    expect(results[0].output).toMatch(/would not open/);
  });
});
