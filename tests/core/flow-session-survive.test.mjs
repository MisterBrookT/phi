// @area tools @speed pr
// @passes-on-base the fake pi became a Node script (the hub runs pi through node with heap flags); the rule is unchanged
// brook 2026-12-18: "pi sessions must outlive the terminal app." Otty was force-quit and every pi died (terminal_lost,
// write EIO), since each pi was a child of an Otty shell. Then (#72 failed, 17:27) quitting Otty killed every pi again: the
// tmux server itself had been started by an Otty tab's `new-session -A`, so macOS held Otty responsible for it and tore it
// down with the app. Now only the hub (a launchd job) starts the server and creates sessions (`new-session -d`); an Otty tab
// only attaches. A terminal dying, or its app quitting, kills a client, never the server or a pi.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { killTmux } from "../helpers/tmux-socket.mjs";
import { launchCommand } from "../../plugins/core/launch.ts";
import { darwin, responsiblePid, spawnDisclaimed } from "../helpers/responsible.mjs";

const tmux = ["/opt/homebrew/bin/tmux", "/usr/bin/tmux", "/usr/local/bin/tmux"].find(existsSync);
const wait = async (ok, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (ok()) return true; return ok(); };
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const launchTs = new URL("../../plugins/core/launch.ts", import.meta.url).pathname;

test("a pi the hub starts survives its Otty tab's whole process group being killed: the hub owns the tmux server, the tab only attaches", { skip: !tmux && "tmux is not installed" }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "phi-survive-")), bin = join(dir, "bin"), pidFile = join(dir, "pi.pid"), socket = `phi-test-${process.pid}`;
  execFileSync("mkdir", ["-p", bin]);
  // A Node script like the real pi: the hub runs it through node with Phi's heap flags (launch.ts PI_NODE_FLAGS).
  writeFileSync(join(bin, "pi"), `#!/usr/bin/env node\nrequire("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setTimeout(() => {}, 600_000);\n`); chmodSync(join(bin, "pi"), 0o755);
  writeFileSync(join(bin, "tmux"), `#!/bin/sh\nexec ${tmux} "$@"\n`); chmodSync(join(bin, "tmux"), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TERM: "xterm-256color" };
  let hubPid = 0;
  t.after(() => { killTmux(socket, tmux); try { if (hubPid) process.kill(hubPid, "SIGKILL"); } catch {} rmSync(dir, { recursive: true, force: true }); });

  // The fake hub: its own process (on macOS responsible for itself, as a launchd job is), running the hub's launch path.
  const hubJs = join(dir, "hub.mjs"), upFile = join(dir, "hub.up");
  writeFileSync(hubJs, `import { launchPi, markHubProcess } from ${JSON.stringify(launchTs)};
import { writeFileSync } from "node:fs";
markHubProcess();
await launchPi(${JSON.stringify(dir)}, "1", { hasOtty: false, name: "survivor", socket: ${JSON.stringify(socket)} });
writeFileSync(${JSON.stringify(upFile)}, String(process.pid));
setTimeout(() => {}, 600_000);
`);
  const argv = [process.execPath, hubJs];
  hubPid = darwin ? spawnDisclaimed(argv, env) : spawn(argv[0], argv.slice(1), { env, detached: true, stdio: "ignore" }).pid;
  assert.ok(await wait(() => existsSync(upFile)), "the hub created the session");
  assert.ok(await wait(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim()), "pi started in tmux");
  const piPid = Number(readFileSync(pidFile, "utf8"));
  const serverPid = Number(execFileSync(tmux, ["-L", socket, "display-message", "-p", "#{pid}"], { encoding: "utf8" }));

  // The fake terminal: a pty in its own process group running the Otty tab's command, as Otty does.
  const tab = launchCommand(dir, "1", true, { name: "survivor" }, undefined, { socket }).args;
  const tabCommand = tab[tab.indexOf("--command") + 1];
  assert.doesNotMatch(tabCommand, /new-session/, "the tab never creates a session or a server");
  const pty = spawn("python3", ["-c", "import pty,sys; pty.spawn(['/bin/sh','-c',sys.argv[1]])", tabCommand], { cwd: dir, env, stdio: "ignore", detached: true });
  assert.ok(await wait(() => execFileSync(tmux, ["-L", socket, "list-clients", "-F", "#{client_pid}"], { encoding: "utf8" }).trim() !== ""), "the tab attached");
  if (darwin) {
    const terminalApp = responsiblePid(process.pid);
    for (const [what, pid] of [["pi", piPid], ["tmux server", serverPid]]) {
      const r = responsiblePid(pid);
      assert.notEqual(r, terminalApp, `${what}'s responsible process is not the terminal's app`);
      assert.ok([hubPid, serverPid, pid].includes(r), `${what} (${pid}) answers to the hub (${hubPid}) or its own server, got ${r}`);
    }
  }
  process.kill(-pty.pid, "SIGKILL");
  assert.ok(await wait(() => !alive(pty.pid)), "the terminal is gone");
  await new Promise(r => setTimeout(r, 300));
  assert.ok(alive(piPid), "pi outlives its terminal");
  assert.ok(alive(serverPid), "the tmux server outlives the terminal");
  execFileSync(tmux, ["-L", socket, "has-session", "-t", "=survivor"]);
});
