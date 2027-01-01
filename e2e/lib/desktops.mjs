// --desktops=N (4 by default on Windows): run specs on N separate Windows desktops at once. Each desktop has its own keyboard focus and pointer, so specs that must run
// alone on one desktop can run beside each other. A hidden desktop never receives real input or OS foreground from Windows, so specs that need
// that run afterwards, alone, on the real desktop.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { killTree } from "./runSpec.mjs";
import { transitiveImports } from "./specAudit.mjs";

const libDir = path.dirname(fileURLToPath(import.meta.url));
const MAX_DESKTOPS = 8;
const DEFAULT_DESKTOPS = 4;
const OTHER_MODE = /^--(concurrency|schedule|shard|retry-failed)(=|$)/; // asking for any of these keeps the runner off the desktops

export function parseDesktops(argv, platform = process.platform) {
  const arg = argv.find(a => a === "--desktops" || a.startsWith("--desktops="));
  if (arg === undefined) return platform === "win32" && !argv.some(a => OTHER_MODE.test(a)) ? DEFAULT_DESKTOPS : undefined;
  const count = Number(arg.split("=")[1]);
  if (!/^--desktops=\d+$/.test(arg) || count < 1 || count > MAX_DESKTOPS) throw new Error(`--desktops needs a whole number from 1 to ${MAX_DESKTOPS}, got "${arg}"`);
  const clash = argv.find(a => OTHER_MODE.test(a));
  if (clash) throw new Error(`--desktops cannot be combined with ${clash}`);
  return count;
}

/** --skip-real-desktop: leave out the specs that would take over the person's screen, mouse and keyboard, and say which. */
export function parseSkipRealDesktop(argv, platform = process.platform) {
  if (!argv.includes("--skip-real-desktop")) return false;
  if (parseDesktops(argv, platform) === undefined) throw new Error("--skip-real-desktop needs a desktops run: Windows, without --concurrency, --schedule, --shard or --retry-failed");
  return true;
}

// A spec that opens another window to take OS foreground (lib/focusWindow.mjs) cannot do so on a hidden desktop.
export function needsRealDesktop(specFile) {
  return [...transitiveImports(specFile)].some(file => path.basename(file) === "focusWindow.mjs");
}

/**
 * Runs `specs` once each: everything not in `realDesktop` from one longest-first queue across `desktops` workers, then the rest alone via
 * `runReal`. A worker that dies fails the spec it held and takes no more; with no worker left, the remaining specs are reported as not run.
 */
export async function runOnDesktops({ specs, realDesktop, desktops, startWorker, runReal, durations = {} }) {
  const shared = specs.filter(name => !realDesktop.has(name));
  const queue = [...shared.filter(n => durations[n] !== undefined).sort((a, b) => durations[b] - durations[a]), ...shared.filter(n => durations[n] === undefined)];
  const results = [], problems = [];
  const failure = (name, reason, extra = {}) => ({ name, code: 1, output: `\n[run-all] ${reason}\n`, durationMs: 0, ...extra });

  async function drive(index) {
    let worker;
    try { worker = await startWorker(index); } catch (error) { problems.push(error.message); return; }
    try {
      while (queue.length > 0) {
        const name = queue.shift();
        try { results.push(await worker.run(name)); } catch (error) {
          problems.push(error.message);
          results.push(failure(name, `desktop ${index} was lost while running "${name}": ${error.message}`));
          return;
        }
      }
    } finally { await Promise.resolve(worker.close()).catch(() => {}); }
  }
  if (queue.length > 0) await Promise.all(Array.from({ length: Math.min(desktops, queue.length) }, (_, i) => drive(i + 1)));
  for (const name of queue.splice(0)) results.push(failure(name, `not run: no desktop was left to run it. ${problems.join("; ")}`, { notRun: true }));
  for (const name of specs.filter(n => realDesktop.has(n))) {
    try { results.push(await runReal(name)); } catch (error) { results.push(failure(name, `the runner failed for "${name}": ${error.message}`)); }
  }
  return results;
}

/** Starts a long-lived node worker on a new desktop (see desktop-launcher.ps1) and talks to it in JSON lines over its stdin and stdout. */
export function startDesktopWorker(index, { e2eDir, runTempDir, keptRunDir, timeoutMs, log = () => {} }) {
  const desktop = `vaultspend-e2e-${process.pid}-${index}`;
  const launcher = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(libDir, "desktop-launcher.ps1"),
    "-Desktop", desktop, "-Node", process.execPath, "-Script", path.join(libDir, "desktopWorker.mjs")], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, VS_DESKTOP_WORKER: JSON.stringify({ e2eDir, runTempDir, keptRunDir, timeoutMs }) },
  });
  let waiting = null, buffer = "", errors = "", gone = null;
  const settle = (error, value) => {
    const current = waiting;
    waiting = null;
    if (!current) return;
    clearTimeout(current.timer);
    if (error) current.reject(error); else current.resolve(value);
  };
  const lost = reason => { gone ??= new Error(`${reason}${errors ? `: ${errors.trim().slice(-600)}` : ""}`); settle(gone); };
  launcher.stdin.on("error", () => {});
  launcher.stderr.on("data", d => (errors += d.toString()));
  launcher.stdout.on("data", d => {
    buffer += d.toString();
    for (let at; (at = buffer.indexOf("\n")) >= 0; ) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (line.startsWith("@@")) settle(null, JSON.parse(line.slice(2)));
      else if (line) log(`[desktop ${index}] ${line}`);
    }
  });
  launcher.on("error", error => lost(`the desktop worker could not start (${error.message})`));
  launcher.on("close", code => lost(`the desktop worker exited with code ${code}`));
  const next = limitMs => new Promise((resolve, reject) => {
    if (gone) return reject(gone);
    const timer = setTimeout(() => { killTree(launcher.pid); lost(`the desktop worker gave no answer in ${limitMs}ms`); }, limitMs);
    waiting = { resolve, reject, timer };
  });
  const worker = {
    async run(name) {
      const reply = next(timeoutMs + 60_000);
      launcher.stdin.write(JSON.stringify({ name }) + "\n");
      return reply;
    },
    // Closing stdin tells the worker to stop; the launcher's job object then ends anything still running on the desktop.
    close() {
      if (gone) return Promise.resolve();
      return new Promise(resolve => {
        const timer = setTimeout(() => killTree(launcher.pid), 10_000);
        launcher.once("close", () => { clearTimeout(timer); resolve(); });
        launcher.stdin.end();
      });
    },
  };
  return next(90_000).then(() => worker);
}
