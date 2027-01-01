// Runs one desktop spec as a child process, with a temp folder of its own and a hard time limit. Used by run-all.mjs and by each desktop worker.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { isolatedTempEnv, keepTempFiles, removeDir } from "./tempDir.mjs";

// child_process.kill() on Windows only signals the immediate process, not
// any processes *it* spawned (tauri-driver, in turn, launches msedgedriver
// and the app itself) — killing just the outer `node spec.mjs` process on
// timeout would orphan those. taskkill's /t walks the whole process tree.
export function killTree(pid) {
  try {
    execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" });
  } catch {
    /* already exited, or taskkill itself unavailable — nothing more to do */
  }
}

// Every spec gets a temp folder of its own (TEMP/TMP point at it, so the spec, its databases, tauri-driver,
// msedgedriver and the app's WebView2 profiles all write there), deleted when the spec ends — passed, failed
// or killed on timeout, when its own exit cleanup never runs. This is what keeps a full run from leaving
// gigabytes of scoped_dir* WebView2 profiles behind. VAULTSPEND_KEEP_E2E_TEMP=1 keeps them for debugging.
export function runSpec(name, { e2eDir, runTempDir, keptRunDir, timeoutMs, onSpawn }) {
  return new Promise((resolve) => {
    const start = Date.now();
    const specTempDir = fs.mkdtempSync(path.join(runTempDir, `${path.basename(name, ".mjs")}-`));
    const child = spawn(process.execPath, [path.join(e2eDir, name)], {
      cwd: path.resolve(e2eDir, ".."),
      stdio: "pipe",
      env: { ...process.env, ...isolatedTempEnv(specTempDir), ...(keptRunDir ? { VAULTSPEND_SHOTS_DIR: path.join(keptRunDir, path.basename(name, ".mjs")) } : {}) },
    });
    onSpawn?.(child);
    let output = "";
    let timedOut = false;
    child.stdout.on("data", (d) => (output += d.toString()));
    child.stderr.on("data", (d) => (output += d.toString()));
    const timer = setTimeout(() => {
      timedOut = true;
      output += `\n[run-all] TIMED OUT after ${timeoutMs}ms — killing process tree (pid ${child.pid})\n`;
      killTree(child.pid);
    }, timeoutMs);
    const removeSpecTemp = () => {
      if (keepTempFiles()) output += `\n[run-all] temp files kept in ${specTempDir}\n`;
      else removeDir(specTempDir);
    };
    child.on("error", (err) => {
      clearTimeout(timer);
      output += `\n[run-all] failed to start "${name}": ${err.stack || err}\n`;
      removeSpecTemp();
      resolve({ name, code: 1, output, durationMs: Date.now() - start });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      removeSpecTemp();
      resolve({ name, code: timedOut ? 1 : code, output, durationMs: Date.now() - start });
    });
  });
}
