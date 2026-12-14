// @area tools @speed pr @mac
// brook 11-10, agreeing to ~/Desktop/phi-vs-codex-timing.md: "these rules ... make the whole mechanism more complicated" / "agreed".
// One timing rule for foreground calls: bash gets a 600 s default wall-clock limit (the model may set its own), and Pi's
// own timeout kills the whole process group. No silence watchdog, no shell-`timeout` regex.
import test from "node:test";
import assert from "node:assert/strict";
import { execSync, execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBashToolDefinition } from "@earendil-works/pi-coding-agent";
import { applyBashDefaultTimeout, BASH_DEFAULT_TIMEOUT_S, skipDevicesInGrep, phiBashTool } from "../../plugins/core/bash-timeout.ts";

test("Pi's bash timeout kills the whole process group: no sleep from it survives", { skip: process.platform === "win32" }, async () => {
  const marker = "307.4242";
  const bash = createBashToolDefinition(tmpdir());
  const t0 = Date.now();
  await bash.execute("t", { command: `sh -c 'sleep ${marker} & sleep ${marker}'`, timeout: 1 }, undefined, undefined, undefined).catch(e => e);
  assert.ok(Date.now() - t0 < 10_000, "returned at the timeout");
  await new Promise(r => setTimeout(r, 300));
  const alive = execSync(`pgrep -f "sleep ${marker}" || true`).toString().trim();
  if (alive) execSync(`pkill -9 -f "sleep ${marker}" || true`);
  assert.equal(alive, "", "both the child and the backgrounded grandchild are gone");
});

test("bash without a timeout gets 600 s; the model's own timeout (higher or lower) is kept; other tools untouched", () => {
  assert.equal(BASH_DEFAULT_TIMEOUT_S, 600);
  const plain = { toolName: "bash", input: { command: "timeout 90 npx jiti t.mjs" } };
  applyBashDefaultTimeout(plain);
  assert.equal(plain.input.timeout, 600);
  const high = { toolName: "bash", input: { command: "x", timeout: 3600 } };
  applyBashDefaultTimeout(high);
  assert.equal(high.input.timeout, 3600);
  const low = { toolName: "bash", input: { command: "x", timeout: 30 } };
  applyBashDefaultTimeout(low);
  assert.equal(low.input.timeout, 30);
  const other = { toolName: "read", input: { path: "x" } };
  applyBashDefaultTimeout(other);
  assert.equal(other.input.timeout, undefined);
});

test("the bash tool says the default in one short line", () => {
  const t = phiBashTool(tmpdir());
  assert.equal(t.name, "bash");
  assert.match(t.description, /Default timeout 600 s; set a higher one for longer work\.$/);
  assert.doesNotMatch(JSON.stringify(t.parameters), /no default timeout/);
});

test("recursive grep skips FIFOs: a FIFO in the tree no longer blocks it", () => {
  for (const [a, b] of [
    ["grep -rln 刘弋 ~/.phi ~/x", "grep -D skip -rln 刘弋 ~/.phi ~/x"],
    ["cd a && grep -D skip -n -r foo .", "cd a && grep -D skip -n -r foo ."],
    ["egrep -R x /", "egrep -D skip -R x /"],
    ["ls | grep foo", "ls | grep foo"],
    ["grep -i foo file", "grep -i foo file"],
    ["grep -D read -r x .", "grep -D read -r x ."],
    ["git grep -r x", "git grep -r x"],
  ]) assert.equal(skipDevicesInGrep(a), b);
  const dir = mkdtempSync(join(tmpdir(), "fifo-grep-"));
  mkdirSync(join(dir, "d")); writeFileSync(join(dir, "d", "a.txt"), "needle\n");
  execFileSync("mkfifo", [join(dir, "d", "pipe")]);
  const r = spawnSync("/bin/sh", ["-c", skipDevicesInGrep(`grep -D skip -rl needle ${dir}`)], { encoding: "utf8", timeout: 5000 });
  assert.equal(r.error, undefined, "did not hang");
  assert.match(r.stdout, /a\.txt/);
});
