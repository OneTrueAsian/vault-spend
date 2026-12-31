// E2E coverage for the leftover-plaintext-files banner (Phase C, Task 9): after converting a
// profile, Settings offers to delete the original plaintext database and its backups; "Keep for
// now" is a session-local dismissal, not a persisted one (it reappears on the next launch); "Delete
// plaintext copies now" asks first, then removes the replaced file and the unchanged backups beside
// it. A file that has changed since, and whatever an earlier restore or move left, is named and never
// deleted; once those are gone too, the banner is gone for good.
//
// Run with: node e2e/feature105_protection_leftovers.mjs

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dismissFirstLaunchDialogs, launchApp, openSettingsGroup } from "./harness.mjs";
import { enableProtectionThroughUI, seedPopulatedProfile, waitForProtectionSetupCompletion, PROTECTION_FINISH_MS } from "./lib/protection.mjs";
import { freshTestDbDir } from "./lib/seed.mjs";
import { invoke } from "./lib/backup_publication.mjs";

const PASSWORD = "correct horse battery staple";
const REGION = "[role='region'][aria-label='Leftover plaintext files']";

const shotsDir = process.env.VS_SCREENS_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), "vaultspend-feature105-"));
fs.mkdirSync(shotsDir, { recursive: true });
const testDbDir = freshTestDbDir();
await seedPopulatedProfile(testDbDir);
const movedDir = path.join(testDbDir, "moved");
const movedBackups = path.join(movedDir, "backups");
const sameBackup = path.join(movedBackups, "vaultspend-20260920-090000.db");
const changedBackup = path.join(movedBackups, "vaultspend-20260921-090000.db");
const olderBackup = path.join(testDbDir, "backups", "vaultspend-20260918-090000.db");
let restoredFile;

let app = await launchApp({ dbDir: testDbDir });
try {
  const { browser } = app;
  // Leave two files behind with the real commands: the one a restore replaces, then the one a move leaves.
  const generation = (await invoke(browser, "get_current_generation")).ok;
  const restored = await invoke(browser, "restore_backup", { filename: "vaultspend-20260918-090000.db", password: null, expectedGeneration: generation });
  assert.ok(!restored.error, `restore: ${restored.error}`);
  restoredFile = path.join(testDbDir, fs.readdirSync(testDbDir).find((name) => name.startsWith("vaultspend-restored-") && name.endsWith(".db")));
  const moved = await invoke(browser, "relocate_data_file", { newDir: movedDir });
  assert.ok(!moved.error, `move: ${moved.error}`);
  fs.mkdirSync(movedBackups, { recursive: true });
  for (const backup of [sameBackup, changedBackup]) fs.copyFileSync(olderBackup, backup);
  await browser.refresh();
  await browser.$(".brand-word").waitForExist({ timeout: 10000 });
  await dismissFirstLaunchDialogs(browser);

  await (await browser.$("button*=Settings")).click();
  await openSettingsGroup(browser, "profiles");
  await enableProtectionThroughUI(browser, PASSWORD);
  await waitForProtectionSetupCompletion(browser);
  await browser.waitUntil(async () => (await browser.$(".page").getText()).includes("Password protection: On"), {
    timeout: PROTECTION_FINISH_MS,
    timeoutMsg: "expected Password protection: On after finishing setup",
  });

  const region = await browser.$(REGION);
  await region.waitForExist({ timeout: 10000, timeoutMsg: "the leftovers banner should appear once conversion finishes" });
  await browser.waitUntil(async () => (await region.getText()).includes("vaultspend.db"), { timeout: 10000, timeoutMsg: "wait for the actual plaintext inventory after its checking state" });
  const regionText = await region.getText();
  assert.match(regionText, /vaultspend\.db/, `expected the original database's path, got:\n${regionText}`);
  assert.match(regionText, /vaultspend-20260918-090000\.db/, `expected the first backup's path, got:\n${regionText}`);
  assert.match(regionText, /vaultspend-20260919-090000\.db/, `expected the second backup's path, got:\n${regionText}`);

  await (await browser.$("button=Keep for now")).click();
  await browser.waitUntil(async () => !(await browser.$(REGION).isExisting()), {
    timeout: 5000,
    timeoutMsg: "Keep for now should dismiss the banner",
  });
} finally {
  await app.close();
}

// Someone uses one of the left-behind files afterwards, so it is no longer what was left.
fs.appendFileSync(changedBackup, "newer");

// Keep for now is session-local, not persisted: relaunching, unlocking and reopening Settings shows
// the banner again — nothing was actually deleted.
app = await launchApp({ dbDir: testDbDir, ready: "[data-profile-selector]" });
try {
  const { browser } = app;
  await (await browser.$("[data-profile-option]")).click();
  await browser.$("[data-profile-lock-screen]").waitForExist({ timeout: 10000 });
  await (await browser.$("#password-form-field")).setValue(PASSWORD);
  await (await browser.$("button[type='submit']")).click();
  await browser.$(".brand-word").waitForExist({ timeout: 10000 });
  await dismissFirstLaunchDialogs(browser);
  await (await browser.$("button*=Settings")).click();
  await openSettingsGroup(browser, "profiles");

  const region = await browser.$(REGION);
  await region.waitForExist({ timeout: 10000, timeoutMsg: "Keep for now must not persist — the banner should reappear on the next launch" });

  await browser.waitUntil(() => browser.$("button=Delete plaintext copies now").isEnabled(), { timeout: 10000 });

  await (await browser.$("button=Delete plaintext copies now")).click();
  await (await browser.$("button*=Delete ")).waitForExist();
  await (await browser.$("button.btn-danger")).scrollIntoView({ block: "end" });
  await browser.saveScreenshot(path.join(shotsDir, "01-confirm-delete.png"));
  await (await browser.$("button.btn-danger")).click();
  await browser.waitUntil(() => browser.execute(() => !!document.querySelector("[aria-label='Files to check yourself']") && !document.querySelector("[aria-label='Leftover plaintext files'][aria-busy='true']")), {
    timeout: 10000,
    timeoutMsg: "the changed file should be listed to check by hand",
  });
  await (await browser.$(REGION)).scrollIntoView();
  await browser.saveScreenshot(path.join(shotsDir, "02-check-yourself.png"));
  const after = await (await browser.$(REGION)).getText();
  assert.match(after, /vaultspend-20260921-090000\.db/, after);
  assert.match(after, /vaultspend-20260918-090000\.db/, after);
  assert.equal(await browser.$("button=Delete plaintext copies now").isEnabled(), false, "nothing is left that the app may delete");
} finally {
  await app.close();
}

assert.ok(!fs.existsSync(path.join(movedDir, "vaultspend.db")), "the file protection replaced should be deleted");
assert.ok(!fs.existsSync(sameBackup), "an unchanged plaintext backup beside it should be deleted");
assert.ok(fs.existsSync(changedBackup), "a file changed since it was left must be kept");
const older = [path.join(testDbDir, "vaultspend.db"), restoredFile, olderBackup];
for (const file of older) assert.ok(fs.existsSync(file), `left by a restore or a move, so only named: ${file}`);
// The person deletes what was listed by hand.
for (const file of [changedBackup, path.join(testDbDir, "vaultspend.db"), restoredFile]) fs.rmSync(file);
fs.rmSync(path.join(testDbDir, "backups"), { recursive: true, force: true });

// A third launch: the banner is gone for good now, not just dismissed.
app = await launchApp({ dbDir: testDbDir, ready: "[data-profile-selector]" });
try {
  const { browser } = app;
  await (await browser.$("[data-profile-option]")).click();
  await browser.$("[data-profile-lock-screen]").waitForExist({ timeout: 10000 });
  await (await browser.$("#password-form-field")).setValue(PASSWORD);
  await (await browser.$("button[type='submit']")).click();
  await browser.$(".brand-word").waitForExist({ timeout: 10000 });
  await dismissFirstLaunchDialogs(browser);
  await (await browser.$("button*=Settings")).click();
  await openSettingsGroup(browser, "profiles");
  await (await browser.$("[data-data-file]")).waitForExist({ timeout: 10000 }); // Settings has fully rendered
  await browser.waitUntil(async () => !(await browser.$(REGION).isExisting()), {
    timeout: 10000,
    timeoutMsg: "with no readable file left, the completed cleanup check must remove the banner",
  });
} finally {
  await app.close();
}

console.log("FEATURE 105 E2E TEST PASSED");
