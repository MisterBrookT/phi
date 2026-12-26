// @area ui-phone @speed pr
// @passes-on-base public prep 2026-12-11: only the fixture names/IPs changed (made-up name, doc IP); behavior is the same
import assert from "node:assert/strict";
import { sessionHub } from "../../helpers/session-hub.mjs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Script } from "node:vm";
import registerRemote from "../../../plugins/remote/index.ts";
import { startRemoteHub } from "../../../plugins/remote/hub/remote-hub.ts";
import { deletableSessionFile, launchableFolder, listFolders, listMemory, readMemory, recentFolders } from "../../../plugins/remote/mac/remote-mac.ts";
import { launchCommand, launchPi } from "../../../plugins/core/launch.ts";
import { tmuxServer } from "../../../plugins/core/tmux-server.ts";
import { relayAllowed } from "../../../plugins/remote/transports/cloudflare/relay-agent.ts";
import { remoteAppHtml } from "../../../plugins/remote/web/build.ts";
import { piSession, say } from "../../helpers/pi-session.mjs";

const token = "t".repeat(32);
const server = tmuxServer(); // this test process's own socket; the live default is asserted in flow-tmux-guard
const auth = { authorization: `Bearer ${token}`, "content-type": "application/json" };

async function fixture(t) {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), "phi-remote-mac-")));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const home = join(dir, "home"), sessions = join(dir, "sessions"), memory = join(home, "hub");
  await mkdir(join(home, "code", "app"), { recursive: true });
  await mkdir(join(home, ".secret"), { recursive: true });
  await writeFile(join(home, "notes.txt"), "not a folder");
  await mkdir(join(sessions, "--code--"), { recursive: true });
  await writeFile(join(sessions, "--code--", "2026-01-01_abc.jsonl"), JSON.stringify({ type: "session", id: "abc", cwd: join(home, "code") }) + "\n");
  await mkdir(join(memory, "skills", "writing"), { recursive: true });
  await writeFile(join(memory, "AGENTS.md"), "# Hub rules\n\n<script>x</script>");
  await writeFile(join(memory, "skills", "writing", "SKILL.md"), "# Writing");
  await writeFile(join(memory, "skills", "writing", "notes.txt"), "no");
  await writeFile(join(dir, "outside.md"), "# secret");
  await symlink(join(dir, "outside.md"), join(memory, "skills", "writing", "escape.md"));
  return { dir, home, sessions, memory };
}

test("folder picker lists recent session folders and visible home subfolders only", async t => {
  const f = await fixture(t);
  assert.deepEqual(await recentFolders(f.sessions), [{ name: "code", path: join(f.home, "code") }]);
  const top = await listFolders("", f.home);
  assert.deepEqual(top.folders.map(x => x.name), ["code", "hub"], "no hidden dirs, no files");
  assert.equal(top.parent, undefined);
  assert.equal((await listFolders(join(f.home, "code"), f.home)).parent, f.home);
  assert.equal(await listFolders(f.dir, f.home), undefined, "outside home is refused");
  assert.equal(await listFolders(join(f.home, "code", ".."), f.home).then(r => r.path), f.home);
  assert.equal(await launchableFolder(join(f.home, "code", "app"), f.home, f.sessions), join(f.home, "code", "app"));
  assert.equal(await launchableFolder(f.dir, f.home, f.sessions), undefined);
  assert.equal(await launchableFolder(join(f.home, "notes.txt"), f.home, f.sessions), undefined);
  assert.equal(await launchableFolder("code", f.home, f.sessions), undefined, "relative paths are refused");
});

// brook 2026-12-18 (#72 failed: quitting Otty killed every pi again): the tmux server an Otty tab started with
// `new-session -A` belonged to Otty. An Otty tab now only attaches; creating is `new-session -d` by the hub.
test("New session starts Pi with remote on in tmux on the hub's socket; an Otty tab only attaches, never creates", async () => {
  const tab = launchCommand("/Users/me/a b", "1", true, { name: "n" }).args;
  assert.deepEqual(tab.slice(0, 5), ["tab", "new", "--cwd", "/Users/me/a b", "--command"]);
  assert.equal(tab[5], `tmux ${server.join(" ")} attach -t =n`);
  assert.doesNotMatch(tab.join(" "), /new-session/);
  assert.deepEqual(launchCommand("/Users/me/a b", "1", false, { name: "n" }), { command: "tmux", args: [...server, "-f", "/dev/null", "new-session", "-d", "-s", "n", "-c", "/Users/me/a b", "env PHI_REMOTE_AUTOSTART=1 node --max-semi-space-size=1 --max-old-space-size=1792 \"$(command -v pi)\" --name 'n'"] });
  const calls = [];
  await launchPi("/x", "1", { hasOtty: false, spawn: async (command, args) => { calls.push([command, ...args]); }, sessionId: "s1", env: { PHI_AGENT: "meta" } });
  assert.deepEqual(calls, [["tmux", ...server, "-f", "/dev/null", "new-session", "-d", "-s", "s1", "-c", "/x", "-e", "PHI_AGENT=meta", "env PHI_REMOTE_AUTOSTART=1 node --max-semi-space-size=1 --max-old-space-size=1792 \"$(command -v pi)\" --session-id 's1'"]]);
});

test("delete accepts only this session's .jsonl inside the sessions folder", async t => {
  const f = await fixture(t);
  const file = join(f.sessions, "--code--", "2026-01-01_abc.jsonl");
  assert.equal(await deletableSessionFile(file, "abc", f.sessions), file);
  assert.equal(await deletableSessionFile(file, "other", f.sessions), undefined, "wrong session id");
  assert.equal(await deletableSessionFile(join(f.sessions, "--code--", "..", "--code--", "2026-01-01_abc.jsonl"), "abc", f.sessions), file);
  await writeFile(join(f.dir, "x_abc.jsonl"), "");
  assert.equal(await deletableSessionFile(join(f.dir, "x_abc.jsonl"), "abc", f.sessions), undefined, "outside sessions");
  await symlink(join(f.dir, "x_abc.jsonl"), join(f.sessions, "--code--", "y_abc.jsonl"));
  assert.equal(await deletableSessionFile(join(f.sessions, "--code--", "y_abc.jsonl"), "abc", f.sessions), undefined, "symlink");
  assert.equal(await deletableSessionFile(file, "../abc", f.sessions), undefined);
});

test("Memory lists hub AGENTS.md and skill Markdown, refusing traversal and escaping symlinks", async t => {
  const f = await fixture(t);
  assert.deepEqual(await listMemory(f.memory), [
    { group: "Hub", name: "AGENTS.md", path: "AGENTS.md" },
    { group: "writing", name: "SKILL.md", path: "skills/writing/SKILL.md" },
  ]);
  assert.equal((await readMemory("skills/writing/SKILL.md", f.memory)).text, "# Writing");
  for (const bad of ["skills/writing/escape.md", "../outside.md", "skills/../../outside.md", "skills/writing/notes.txt", join(f.dir, "outside.md"), "code.md"]) assert.equal(await readMemory(bad, f.memory), undefined, bad);
  await writeFile(join(f.memory, "skills", "big.md"), "x".repeat(300_000));
  assert.equal(await readMemory("skills/big.md", f.memory), undefined, "size limit");
});

test("hub folder, launch, and memory endpoints require the token and validate input", async t => {
  const f = await fixture(t);
  const launched = [];
  const hub = await startRemoteHub({ token, port: 0, home: f.home, sessionsDir: f.sessions, memoryRoot: f.memory, launch: async dir => { launched.push(dir); } });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  for (const path of ["/api/folders", "/api/memory", "/api/memory/file?path=AGENTS.md"]) assert.equal((await fetch(base + path)).status, 401, path);
  assert.equal((await fetch(`${base}/api/launch`, { method: "POST", body: JSON.stringify({ path: f.home }) })).status, 401);
  const folders = await (await fetch(`${base}/api/folders`, { headers: auth })).json();
  assert.deepEqual(folders.recent.map(x => x.name), ["code"]);
  assert.equal((await fetch(`${base}/api/folders?path=${encodeURIComponent(f.dir)}`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${base}/api/launch`, { method: "POST", headers: auth, body: JSON.stringify({ path: f.dir }) })).status, 400);
  assert.equal((await fetch(`${base}/api/launch`, { method: "POST", headers: auth, body: JSON.stringify({ path: join(f.home, "code") }) })).status, 202);
  assert.deepEqual(launched, [join(f.home, "code")]);
  assert.equal((await (await fetch(`${base}/api/memory`, { headers: auth })).json()).length, 2);
  const file = await (await fetch(`${base}/api/memory/file?path=AGENTS.md`, { headers: auth })).json();
  assert.match(file.html, /<h1>Hub rules<\/h1>/);
  assert.doesNotMatch(file.html, /<script>/, "Markdown HTML is escaped");
  assert.equal((await fetch(`${base}/api/memory/file?path=skills/writing/escape.md`, { headers: auth })).status, 404);
});

test("the encrypted relay forwards the new endpoints and nothing broader", () => {
  for (const [path, method] of [["/api/folders", "GET"], ["/api/folders?path=%2FUsers", "GET"], ["/api/memory", "GET"], ["/api/memory/file?path=AGENTS.md", "GET"], ["/api/launch", "POST"]]) assert.ok(relayAllowed(path, method), path);
  assert.ok(!relayAllowed("/api/launch", "GET"));
  assert.ok(!relayAllowed("/agent/x", "PUT"));
});

test("the phone app script parses and has New session and Close/Delete controls, but no Memory section", () => {
  const script = remoteAppHtml.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.doesNotThrow(() => new Script(script));
  assert.match(remoteAppHtml, /id="newSession" aria-label="New session"/, "New session is an icon button (sidebar v2, 11-23)");
  assert.match(script, /data-more=/);
  assert.match(script, /action:del\?'delete':'close'/);
  assert.match(script, /confirm\(/);
  assert.doesNotMatch(remoteAppHtml, /id="memory"/);
});

async function remoteSession(t, extra) {
  const dir = realpathSync(await mkdtemp(join(tmpdir(), "phi-remote-close-")));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const tokenPath = join(dir, "token");
  const probe = await sessionHub(t, tokenPath), port = probe.port;
  const h = await piSession(t, () => say("ok"), { tools: [], extensions: [pi => registerRemote(pi, { port, tokenPath, transports: [], ...extra(dir) })] });
  return { dir, h, base: `http://127.0.0.1:${port}`, tokenPath };
}

test("PHI_REMOTE_AUTOSTART turns remote on at Pi startup", async t => {
  process.env.PHI_REMOTE_AUTOSTART = "1";
  t.after(() => { delete process.env.PHI_REMOTE_AUTOSTART; });
  const { h, base, tokenPath } = await remoteSession(t, () => ({}));
  assert.equal(process.env.PHI_REMOTE_AUTOSTART, undefined, "not inherited by child processes");
  const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}` };
  const id = h.session.sessionManager.getSessionId();
  let list = [];
  for (let i = 0; i < 100 && !list.some(s => s.id === id); i++) { list = await (await fetch(`${base}/api/sessions`, { headers })).json(); await new Promise(r => setTimeout(r, 30)); }
  assert.ok(list.some(s => s.id === id));
});

test("phone Delete quits Pi and removes only that session's file; Close keeps it", async t => {
  for (const action of ["close", "delete"]) {
    const { dir, h, base, tokenPath } = await remoteSession(t, dir => ({ sessionsDir: join(dir, "sessions") }));
    await h.session.prompt("/rc");
    const id = h.session.sessionManager.getSessionId();
    const file = join(dir, "sessions", "--proj--", `2026_${id}.jsonl`);
    await mkdir(join(dir, "sessions", "--proj--"), { recursive: true });
    await writeFile(file, "{}\n");
    h.session.sessionManager.getSessionFile = () => file;
    let quit = false;
    h.session._extensionShutdownHandler = undefined;
    await h.session.bindExtensions({ mode: "rpc", shutdownHandler: () => { quit = true; void h.session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" }); } });
    const headers = { authorization: `Bearer ${(await readFile(tokenPath, "utf8")).trim()}`, "content-type": "application/json" };
    assert.equal((await fetch(`${base}/api/sessions/${id}/action`, { method: "POST", headers, body: JSON.stringify({ action }) })).status, 202);
    for (let i = 0; i < 100 && (!quit || (action === "delete" && existsSync(file))); i++) await new Promise(r => setTimeout(r, 30));
    assert.ok(quit, `${action} quits Pi`);
    assert.equal(existsSync(file), action === "close");
  }
});

test("launchPi adds a tab to an open Otty window, never starts a second Otty, and passes session id and name", async () => {
  const calls = [];
  const spawn = async (command, args) => { calls.push([command, ...args]); };
  await (await launchPi("/p", "1", { hasOtty: true, window: async () => "w_1", spawn, sessionId: "foryou-x", name: "4u", prompt: "go" })).tab;
  assert.deepEqual(calls[0].slice(0, 6), ["tmux", ...server, "-f", "/dev/null", "new-session"], "the session is created detached first");
  assert.match(calls[0].at(-1), /^env PHI_REMOTE_AUTOSTART=1 node --max-semi-space-size=1 --max-old-space-size=1792 "\$\(command -v pi\)" --session-id 'foryou-x' --name '4u' 'go'$/);
  assert.deepEqual(calls[1].slice(0, 6), ["otty", "tab", "new", "--window", "w_1", "--cwd"]);
  assert.equal(calls[1].at(-2), `tmux ${server.join(" ")} attach -t =4u`);
  await (await launchPi("/p", "1", { hasOtty: true, window: async () => undefined, spawn })).tab;
  assert.equal(calls.length, 3, "Otty not running: only the tmux session, not a new Otty app");
  assert.equal(calls[2][0], "tmux");
  assert.ok(calls[1].includes("--no-focus"), "phone taps open quietly");
  await (await launchPi("/p", "1", { hasOtty: true, window: async () => "w_1", spawn, focus: true })).tab;
  assert.ok(!calls[4].includes("--no-focus"), "Mac taps bring the tab to the front");
});

// A failed tab was reported as a failed start while the Pi already ran, so sending again started a second one.
test("an Otty tab that fails or never answers does not fail or hold up the start: the Pi runs in tmux", async () => {
  for (const tab of [async () => { throw Error("Otty quit"); }, () => new Promise(() => {})]) {
    const made = [];
    const spawn = async (command, args) => { if (command === "tmux") made.push(args); else await tab(); };
    const r = await Promise.race([launchPi("/p", "1", { hasOtty: true, window: async () => "w_1", spawn, name: "n" }).then(() => "started", e => `failed: ${e.message}`), new Promise(ok => setTimeout(ok, 500, "held up"))]);
    assert.equal(r, "started"); assert.equal(made.length, 1);
  }
  const made = [];
  const r = await Promise.race([launchPi("/p", "1", { hasOtty: true, window: () => new Promise(() => {}), spawn: async c => { made.push(c); }, name: "n" }).then(() => "started"), new Promise(ok => setTimeout(ok, 500, "held up"))]);
  assert.deepEqual([r, made], ["started", ["tmux"]], "Otty hangs when asked for its window");
});

test("ottyWindow prefers the focused window and tolerates errors", async () => {
  const { ottyWindow } = await import("../../../plugins/core/launch.ts");
  assert.equal(await ottyWindow("otty", async () => JSON.stringify({ data: [{ id: "a" }, { id: "b", focused: true }] })), "b");
  assert.equal(await ottyWindow("otty", async () => JSON.stringify({ data: [] })), undefined);
  assert.equal(await ottyWindow("otty", async () => { throw Error("no socket"); }), undefined);
});

test("Resume lists saved sessions newest first like pi -r, skipping live and empty ones", async t => {
  const { pastSessions } = await import("../../../plugins/remote/mac/remote-mac.ts");
  const { utimes } = await import("node:fs/promises");
  const f = await fixture(t);
  const dir = join(f.sessions, "--code--");
  const write = async (name, lines, at) => { const p = join(dir, name); await writeFile(p, lines.map(l => JSON.stringify(l)).join("\n") + "\n"); await utimes(p, at, at); return p; };
  const cwd = join(f.home, "code");
  const user = text => ({ type: "message", message: { role: "user", content: [{ type: "text", text }] } });
  const older = await write("1_old.jsonl", [{ type: "session", id: "old", cwd }, user("fix the   build")], 1000);
  const named = await write("2_named.jsonl", [{ type: "session", id: "named", cwd }, user("hi"), { type: "session_info", name: "Release" }], 2000);
  await write("3_live.jsonl", [{ type: "session", id: "live", cwd }, user("live one")], 3000);
  await mkdir(join(dir, "subagent-artifacts"), { recursive: true });
  const list = await pastSessions(f.sessions, new Set(["live"]));
  assert.deepEqual(list.map(s => [s.id, s.name, s.firstMessage, s.cwd, s.path]), [["named", "Release", "hi", cwd, named], ["old", undefined, "fix the build", cwd, older]], "abc has no messages and live is connected");
});

// The hub reads the 50 newest sessions each time the phone opens the list; one can be over 100 MB. Read as whole strings they
// took 740 MB and blocked the hub for 0.4 s (12-26). Measured, not forced with a small heap: Node running out of memory writes a
// macOS crash report, and a new report stops a release. Peak growth in 60 runs: 75 to 132 MB; as whole strings 402 MB.
test("Resume lists a 128 MB session without holding it whole, with the last name and text split between reads", async t => {
  const f = await fixture(t), dir = join(f.sessions, "--code--"), row = o => JSON.stringify(o) + "\n";
  const reply = row({ type: "message", message: { role: "assistant", content: "x".repeat(1 << 20) } });
  const text = "你好".repeat(60_000); // longer than one read, so characters fall on the edge
  await writeFile(join(dir, "9_big.jsonl"), row({ type: "session", id: "big", cwd: join(f.home, "code") }) + row({ type: "message", message: { role: "user", content: text } })
    + row({ type: "session_info", name: "First" }) + reply.repeat(128) + JSON.stringify({ type: "session_info", name: "Last" })); // no newline at the end
  const url = new URL("../../../plugins/remote/mac/remote-mac.ts", import.meta.url).href;
  const code = `const { pastSessions } = await import(${JSON.stringify(url)}); const peak = () => process.resourceUsage().maxRSS / 1024, before = peak();
    const list = await pastSessions(${JSON.stringify(f.sessions)}); console.log(JSON.stringify({ list, grew: Math.round(peak() - before) }));`;
  const { execFile } = await import("node:child_process"), { promisify } = await import("node:util");
  const { stdout } = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", code]);
  const { list, grew } = JSON.parse(stdout), big = list.find(s => s.id === "big");
  assert.ok(grew < 200, `peak memory grew by ${grew} MB`);
  assert.deepEqual([big?.name, big?.firstMessage], ["Last", text.slice(0, 200)]);
});

test("Resume accepts only a real session file under the sessions folder", async t => {
  const { resumableSession } = await import("../../../plugins/remote/mac/remote-mac.ts");
  const f = await fixture(t);
  const file = join(f.sessions, "--code--", "2026-01-01_abc.jsonl");
  await writeFile(file, JSON.stringify({ type: "session", id: "abc", cwd: join(f.home, "code") }) + "\n" + JSON.stringify({ type: "message", message: { role: "user", content: "x" } }) + "\n");
  assert.deepEqual(await resumableSession(file, f.sessions), { file, cwd: join(f.home, "code") });
  assert.deepEqual(await resumableSession(join(f.sessions, "--code--", "..", "--code--", "2026-01-01_abc.jsonl"), f.sessions), { file, cwd: join(f.home, "code") });
  await writeFile(join(f.dir, "out.jsonl"), await readFile(file, "utf8"));
  await symlink(join(f.dir, "out.jsonl"), join(f.sessions, "--code--", "link.jsonl"));
  for (const bad of [join(f.dir, "out.jsonl"), join(f.sessions, "--code--", "link.jsonl"), join(f.sessions, "--code--", "..", "..", "out.jsonl"), join(f.home, "notes.txt"), "relative.jsonl", 42, join(f.sessions, "--code--", "missing.jsonl")])
    assert.equal(await resumableSession(bad, f.sessions), undefined, String(bad));
});

test("Resume reopens the file with pi --session in its folder through the New session launcher", async t => {
  assert.deepEqual(launchCommand("/w", "1", false, { session: "/s/a b.jsonl" }), { command: "tmux", args: [...server, "-f", "/dev/null", "new-session", "-d", "-s", "a b", "-c", "/w", "env PHI_REMOTE_AUTOSTART=1 node --max-semi-space-size=1 --max-old-space-size=1792 \"$(command -v pi)\" --session '/s/a b.jsonl'"] });
  const f = await fixture(t);
  const file = join(f.sessions, "--code--", "2026-01-01_abc.jsonl");
  await writeFile(file, JSON.stringify({ type: "session", id: "abc", cwd: join(f.home, "code") }) + "\n" + JSON.stringify({ type: "message", message: { role: "user", content: "x" } }) + "\n");
  const launched = [];
  const hub = await startRemoteHub({ token, port: 0, sessionsDir: f.sessions, home: f.home, stopped: { panes: async () => [], running: () => new Set(), launchedAt: () => 0, launching() {} }, launch: async (dir, session, first) => { launched.push(first ? [dir, session, first] : [dir, session]); } });
  t.after(() => hub.close());
  const base = `http://127.0.0.1:${hub.port}`;
  const past = await (await fetch(base + "/api/past", { headers: auth })).json();
  assert.deepEqual(past.map(p => p.id), ["abc"]);
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ path: join(f.dir, "x.jsonl") }) })).status, 400);
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ path: file }) })).status, 202);
  assert.deepEqual(launched, [[join(f.home, "code"), file]]);
  assert.ok(relayAllowed("/api/past", "GET") && relayAllowed("/api/resume", "POST"));
  // brook 12-18 (tmux-owner): by id too, so the lead can move a live session into the hub's tmux server, name and parent kept.
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ id: "nope" }) })).status, 400);
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ id: "abc" }) })).status, 409, "its first start is still under way");
  // Its file is named after another session, as after a /new: the id inside counts, by id and by path.
  const other = join(f.sessions, "--code--", "2026-01-02_abc.jsonl");
  await writeFile(other, JSON.stringify({ type: "session", id: "def", cwd: join(f.home, "code") }) + "\n" + JSON.stringify({ type: "message", message: { role: "user", content: "y" } }) + "\n");
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ id: "def", name: "news.infra", parent: "p-1" }) })).status, 202);
  assert.equal((await fetch(base + "/api/resume", { method: "POST", headers: auth, body: JSON.stringify({ path: other }) })).status, 409);
  assert.deepEqual(launched.at(-1), [join(f.home, "code"), other, { tmuxName: "news_infra", env: { PI_SESSION_ID: "p-1" } }]);
  assert.doesNotMatch(remoteAppHtml, /id="resumeSession"/, "brook 11-17: the Resume row is gone from the sidebar; the API stays");
});

// brook 11-13 16:22: "my Mac sometimes switches to another session, as if a new session opened". Otty's --no-focus still
// makes the new tab active (4u reproduced on 1.6.5), so a background open gives the previous tab back.
test("a background Otty tab ends with the previous tab active and the previous app in front; focus:true does not restore", async () => {
  const { ottyBackgroundTab } = await import("../../../plugins/core/launch.ts");
  const fake = (frontApp = "com.otty.app") => {
    const o = { tabs: [{ id: "t_a", active: true }, { id: "t_b", active: false }], front: frontApp, calls: [] };
    o.run = async (cmd, args) => {
      o.calls.push([cmd, ...args].join(" "));
      if (cmd === "lsappinfo") return args[0] === "front" ? "ASN:0x0-1:\n" : `"LSBundleID"="${o.front}"\n`;
      if (cmd === "open") { o.front = args[1]; return ""; }
      if (args[1] === "list") return JSON.stringify({ data: o.tabs });
      if (args[1] === "new") { for (const t of o.tabs) t.active = false; o.tabs.push({ id: "t_new", active: true }); return ""; } // what Otty does, flag or not
      if (args[1] === "focus") { for (const t of o.tabs) t.active = t.id === args[2]; o.front = "com.otty.app"; return ""; }
      throw new Error("unexpected " + args.join(" "));
    };
    return o;
  };
  const o = fake();
  await ottyBackgroundTab(["--cwd", "/p", "--command", "pi"], "otty", o.run);
  assert.equal(o.tabs.find(t => t.active).id, "t_a", "the tab brook was on is active again");
  assert.ok(o.calls.includes("otty tab new --cwd /p --command pi --no-focus")); assert.ok(!o.calls.some(c => c.startsWith("open ")));
  // brook was in another app: Otty's focus call brings Otty forward, so that app comes back.
  const s = fake("com.apple.Safari");
  await ottyBackgroundTab(["--cwd", "/p", "--command", "pi"], "otty", s.run);
  assert.equal(s.tabs.find(t => t.active).id, "t_a"); assert.equal(s.front, "com.apple.Safari");
  // The hub launch and the 4u wake go through it; a launch that asks for focus keeps the new tab.
  const h = fake();
  await launchPi("/p", "1", { hasOtty: true, window: async () => "w_1", run: h.run, spawn: async () => {} });
  assert.equal(h.tabs.find(t => t.active).id, "t_a");
  const f = fake(), spawned = [];
  await launchPi("/p", "1", { hasOtty: true, window: async () => "w_1", run: f.run, focus: true, spawn: async (c, a) => { if (c === "tmux") return; spawned.push(a); await f.run(c, a); } });
  assert.equal(f.tabs.find(t => t.active).id, "t_new"); assert.ok(!spawned[0].includes("--no-focus")); assert.ok(!f.calls.some(c => c.includes("tab focus")));
  // Otty not answering the list: the tab still opens, nothing else is touched.
  const calls = [];
  await ottyBackgroundTab(["--cwd", "/p"], "otty", async (c, a) => { calls.push(a.join(" ")); if (a[1] !== "new") throw new Error("no"); return ""; });
  assert.ok(calls.includes("tab new --cwd /p --no-focus")); assert.ok(!calls.some(c => c.startsWith("tab focus")));
});

test("every background tab open goes through the one helper", () => {
  // brook 12-18: reopen goes through launchPi (the hub's tmux server, then the background tab), never a bare `pi` in an Otty tab.
  for (const f of ["plugins/remote/mac/reopen.ts"]) { const src = readFileSync(f, "utf8"); assert.match(src, /launchPi\(/, f); assert.doesNotMatch(src, /"tab", "new"|ottyBackgroundTab\(/, f); }
});

// phi-perf 12-20 (9.1 GB swap, 14 idle Pis at 400-800 MB): Node's default heap sizing let an idle Pi on a long session keep
// ~780 MB for a ~135 MB live heap. Every Pi the hub starts gets an explicit old-space limit (V8 then sizes the heap to what is
// live: ~340 MB), set on node's command line so a `node` the Pi runs keeps Node's defaults (NODE_OPTIONS would leak to it).
test("a Pi the hub starts runs with Phi's heap limits on node's command line, not in NODE_OPTIONS", async () => {
  const { PI_NODE_FLAGS } = await import("../../../plugins/core/launch.ts");
  assert.ok(PI_NODE_FLAGS.some(f => /^--max-old-space-size=\d+$/.test(f)));
  const cmd = launchCommand("/w", "1", false, {}).args.at(-1);
  assert.ok(cmd.includes(`node ${PI_NODE_FLAGS.join(" ")} "$(command -v pi)"`));
  assert.doesNotMatch(cmd, /NODE_OPTIONS/);
});
