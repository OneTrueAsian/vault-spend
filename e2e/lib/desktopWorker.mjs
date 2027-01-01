// Runs on a desktop of its own (started by desktop-launcher.ps1): takes one spec name per line on stdin and answers with its result.
// The end of stdin (the runner finished, was stopped or died) ends the spec in hand and this process.
import { createInterface } from "node:readline";
import { killTree, runSpec } from "./runSpec.mjs";

const settings = JSON.parse(process.env.VS_DESKTOP_WORKER);
delete process.env.VS_DESKTOP_WORKER;
const reply = value => process.stdout.write(`@@${JSON.stringify(value)}\n`);
let current = null;
const input = createInterface({ input: process.stdin });
input.on("line", async line => {
  const { name } = JSON.parse(line);
  const result = await runSpec(name, { ...settings, onSpawn: child => (current = child) });
  current = null;
  reply(result);
});
input.on("close", () => {
  if (current) killTree(current.pid);
  process.exit(0);
});
reply({ ready: true });
