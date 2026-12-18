// @area tools @speed pr
// brook 2026-12-18: "pi sessions must outlive the terminal app." Otty was force-quit and every pi died (terminal_lost,
// write EIO), since each pi was a child of an Otty shell. Now every pi launchPi starts runs in tmux on Phi's own socket;
// the Otty tab only attaches (new-session -A), so killing the terminal kills a client, never the pi.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { launchPi } from "../../plugins/core/launch.ts";

const tmux = ["/opt/homebrew/bin/tmux", "/usr/bin/tmux", "/usr/local/bin/tmux"].find(existsSync);
const wait = async (ok, ms = 5000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (ok()) return true; return ok(); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("a pi started in an Otty tab survives the terminal being killed: it lives in tmux on the phi socket", { skip: !tmux && "tmux is not installed" }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "phi-survive-")), bin = join(dir, "bin"), pidFile = join(dir, "pi.pid"), socket = `phi-test-${process.pid}`;
  execFileSync("mkdir", ["-p", bin]);
  writeFileSync(join(bin, "pi"), `#!/bin/sh\necho $$ > ${pidFile}\nexec sleep 600\n`); chmodSync(join(bin, "pi"), 0o755);
  writeFileSync(join(bin, "tmux"), `#!/bin/sh\nexec ${tmux} "$@"\n`); chmodSync(join(bin, "tmux"), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: dir, TERM: "xterm-256color" };
  t.after(() => { try { execFileSync(tmux, ["-L", socket, "kill-server"], { stdio: "ignore" }); } catch {} rmSync(dir, { recursive: true, force: true }); });
  const calls = [];
  await launchPi(dir, "1", { hasOtty: true, window: async () => "w_1", spawn: async (c, a) => { calls.push([c, ...a]); }, name: "survivor", socket });
  const tabCommand = calls[0][calls[0].indexOf("--command") + 1];
  // The fake terminal: a pty running the tab's command, as Otty does (python's pty works on macOS and Linux alike).
  const pty = spawn("python3", ["-c", "import pty,sys; pty.spawn(['/bin/sh','-c',sys.argv[1]])", tabCommand], { cwd: dir, env, stdio: "ignore" });
  assert.ok(await wait(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim()), "the tab started pi");
  const piPid = Number(readFileSync(pidFile, "utf8"));
  process.kill(pty.pid, "SIGKILL");
  assert.ok(await wait(() => !alive(pty.pid)), "the terminal is gone");
  await new Promise(r => setTimeout(r, 300));
  assert.ok(alive(piPid), "pi outlives its terminal");
  execFileSync(tmux, ["-L", socket, "has-session", "-t", "=survivor"]);
});
