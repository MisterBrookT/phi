// @area relay/pins @speed pr
// @passes-on-base only the runner copy gained release-check.mjs, which upgrade-check.mjs now imports
// brook 2026-12-12: "a release must never break my running sessions again. Last night a release reloaded running
// sessions in place and they lost their extensions." Rule: before a candidate goes live, a real pi in tmux on the live
// release, with a background job running, reloads in place onto the candidate (scripts/upgrade-check.mjs). Every tool
// it had must still be there and it must PUT to the (scratch) hub after the reload; else the candidate is refused.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { upgradeCheck } from "../../scripts/upgrade-check.mjs";

const repo = new URL("../..", import.meta.url).pathname;
const tool = name => `export default function (pi) {
	pi.registerTool({ name: ${JSON.stringify(name)}, label: ${JSON.stringify(name)}, description: "fixture", parameters: { type: "object", properties: { action: { type: "string" }, command: { type: "string" } } },
		async execute() { return { content: [{ type: "text", text: "started job 1" }], details: {} }; } });
}
`;
/** A fixture release: the base's real remote plugin (the PUTs), a `job` tool, and `extra` unless dropped. */
function release(home, id, { extra = true, removed = false, job = true } = {}) {
	const dir = join(home, "releases", id); mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "job.ts"), tool("job"));
	if (!removed) writeFileSync(join(dir, "extra.ts"), tool("extra_tool"));
	const extensions = [join(repo, "plugins/remote/index.ts"), ...(job ? ["./job.ts"] : []), ...(extra ? ["./extra.ts"] : [])];
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: `fixture-${id}`, type: "module", pi: { extensions } }));
	return dir;
}

test("an upgrade that keeps every extension passes; one that loses a plugin is refused", { timeout: 200_000 }, async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-upgrade-test-"));
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const from = release(home, "v1"), good = release(home, "v2"), broken = release(home, "v2-broken", { extra: false });
	const removed = release(home, "v2-removed", { extra: false, removed: true });
	const quiet = () => {};
	const ok = await upgradeCheck({ from, to: good, log: quiet });
	assert.deepEqual(ok, { ok: true, broke: [] });
	const bad = await upgradeCheck({ from, to: broken, log: quiet });
	assert.equal(bad.ok, false);
	assert.match(bad.broke.join("\n"), /tools gone after the upgrade: extra_tool/);
	// brook 12-12: #284 removed pi_docs (its file deleted) and every later release was refused. A tool whose file is gone
	// from the candidate was removed on purpose; only a tool whose file is still there and did not load is lost.
	assert.deepEqual(await upgradeCheck({ from, to: removed, log: quiet }), { ok: true, broke: [] });
});

// brook 2026-12-13: "the new upgrade check is refusing every release ... fails only inside the release run." Rule: the
// check passes when run the way launchd runs it (proxy env set, scripts copied to ~/.phi/release-runner/<sha> with a
// symlinked node_modules). When the check itself breaks (pi never sends the fake model its tool request), it reports
// `broken`, not a refused candidate, so release.mjs alerts once instead of blocking every release.
test("the check passes under a proxy env from a release-runner copy; a check that cannot run reports broken", { timeout: 200_000 }, async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-upgrade-runner-"));
	const saved = Object.fromEntries(["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "no_proxy"].map(k => [k, process.env[k]]));
	t.after(() => { rmSync(home, { recursive: true, force: true }); for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : process.env[k] = v; });
	for (const k of ["http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"]) process.env[k] = "http://127.0.0.1:9"; // a dead proxy
	delete process.env.NO_PROXY; delete process.env.no_proxy;
	const runner = join(home, "release-runner/abc"); mkdirSync(join(runner, "scripts"), { recursive: true });
	for (const f of ["upgrade-check.mjs", "release-check.mjs"]) cpSync(join(repo, "scripts", f), join(runner, "scripts", f));
	symlinkSync(join(repo, "node_modules"), join(runner, "node_modules"));
	const { upgradeCheck: runnerCheck } = await import(join(runner, "scripts/upgrade-check.mjs"));
	const from = release(home, "v1"), to = release(home, "v2");
	assert.deepEqual(await runnerCheck({ from, to, log: () => {} }), { ok: true, broke: [] });
	const noTool = join(home, "releases/no-bg"); mkdirSync(noTool, { recursive: true });
	writeFileSync(join(noTool, "job.ts"), tool("job"));
	writeFileSync(join(noTool, "hide.ts"), `export default pi => { pi.on("session_start", () => pi.setActiveTools(pi.getActiveTools().filter(t => t !== "job"))); };\n`);
	writeFileSync(join(noTool, "package.json"), JSON.stringify({ name: "fixture-no-bg", type: "module", pi: { extensions: [join(repo, "plugins/remote/index.ts"), "./job.ts", "./hide.ts"] } }));
	// brook 2026-12-21 (dev-loop): phi-personal's foryou hid the job tool in every session and the check waited out its whole
	// budget on each release (~145 s, "timed out: the job tool call"). Rule: a prompt that reaches the model without a
	// job tool ends the check at once, saying so.
	const t0 = Date.now(), r = await runnerCheck({ from: noTool, to: noTool, log: () => {} });
	assert.equal(r.ok, false);
	assert.match(r.broken ?? "", /pi offered the model no job tool/);
	assert.ok(Date.now() - t0 < 30_000, `took ${Date.now() - t0} ms, want the check to stop at the prompt`);
});

// 2026-12-25 (phi and pi-x separate): the job tool is pi-x's. phi released alone made this check report itself broken, so the
// candidate went live unchecked. Rule: a release without a job tool is checked all the same, with one turn and the same reload
// in place, and a lost extension still refuses the candidate.
test("a release without any job tool is still checked: the reload keeps its tools, or the candidate is refused", { timeout: 200_000 }, async t => {
	const home = mkdtempSync(join(tmpdir(), "phi-upgrade-alone-")), lines = [];
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const from = release(home, "v1", { job: false }), good = release(home, "v2", { job: false }), broken = release(home, "v2-broken", { job: false, extra: false });
	assert.deepEqual(await upgradeCheck({ from, to: good, log: m => lines.push(m) }), { ok: true, broke: [] }, lines.join("\n"));
	assert.match(lines.join("\n"), /no job tool in this release/);
	const bad = await upgradeCheck({ from, to: broken, log: () => {} });
	assert.equal(bad.broken, undefined); assert.match(bad.broke.join("\n"), /tools gone after the upgrade: extra_tool/);
});

// brook 2026-12-14: 11 pi processes but 9 sessions registered. One was the scratch pi of an upgrade check killed at its
// timeout (SIGTERM skipped its cleanup), alive for 2 days in its own tmux server. Rule: each upgrade check kills the tmux
// server of every earlier check whose process is gone, and its own on a signal.
test("upgrade check sweeps the tmux servers of earlier checks whose process is gone", async () => {
	const { sweepUpgradeServers } = await import("../../scripts/upgrade-check.mjs");
	const dir = mkdtempSync(join(tmpdir(), "phi-tmux-"));
	try {
		for (const n of ["111-a", "222-b", "other"]) { mkdirSync(join(dir, n)); writeFileSync(join(dir, n, "s"), ""); }
		mkdirSync(join(dir, "333-c")); // its server is already gone
		const killed = [];
		const swept = sweepUpgradeServers({ dir, alive: pid => pid === 222, kill: n => killed.push(n) > 0 });
		assert.deepEqual(swept, ["111-a"]);
		assert.deepEqual(killed, [join(dir, "111-a", "s")], "by full path");
		// tools 2026-12-25: a server that could not be stopped is reached only through its socket: keep it, and name it in the log.
		writeFileSync(join(dir, "111-a", "s"), ""); const lines = [];
		assert.deepEqual(sweepUpgradeServers({ dir, alive: pid => pid === 222, kill: () => false, log: m => lines.push(m) }), []);
		assert.ok(existsSync(join(dir, "111-a", "s")), "the socket stays"); assert.match(lines.join(), /111-a/);
	} finally { rmSync(dir, { recursive: true, force: true }); }
	const src = (await import("node:fs")).readFileSync(new URL("../../scripts/upgrade-check.mjs", import.meta.url), "utf8");
	assert.match(src, /process\.once\("SIGTERM", onSignal\)/, "its own server dies on SIGTERM");
});

// tools 2026-12-25: the check of c734ada0 ran into its 240 s limit with no step logged. Its sweep listed the Mac's whole temp
// folder (377,754 entries) and its kill-server had no time limit. Rules: scratch folders sit in one folder of their own, the only
// one swept; the sweep is logged before and after; a tmux server that does not answer is given up on.
test("upgrade check keeps to its own folder, logs its sweep, and gives up on a stuck tmux server", async () => {
	const { stopServer, upgradeRoot } = await import("../../scripts/upgrade-check.mjs");
	const dir = mkdtempSync(join(tmpdir(), "u-")), lines = [];
	try {
		assert.equal(upgradeRoot(), join(tmpdir(), "phi-upgrade"));
		mkdirSync(join(dir, "from")); mkdirSync(join(dir, "to"));
		await upgradeCheck({ from: join(dir, "from"), to: join(dir, "to"), stepMs: { start: 1 }, log: m => lines.push(m) });
		assert.match(lines[0], /^sweeping servers of earlier checks/); assert.match(lines[1], /^swept 0 \(\d+\.\d s\)$/);
		assert.match(lines.find(l => l.startsWith("scratch kept: ")) ?? "", new RegExp(`${join("phi-upgrade", String(process.pid))}-`));
		const stuck = join(dir, "tmux"); writeFileSync(stuck, "#!/bin/sh\nexec sleep 20\n", { mode: 0o700 });
		const t0 = Date.now(); assert.equal(stopServer(join(dir, "s"), { bin: stuck, ms: 300 }), false); assert.ok(Date.now() - t0 < 5000);
		const says = (name, text) => { const f = join(dir, name); writeFileSync(f, `#!/bin/sh\necho "${text}" >&2\nexit 1\n`, { mode: 0o700 }); return stopServer(join(dir, "s"), { bin: f }); };
		assert.equal(says("dead", "no server running on /x/s"), true, "a server already gone needs no stop");
		assert.equal(says("gone", "error connecting to /x/s (Connection refused)"), true);
		assert.equal(says("denied", "error connecting to /x/s (Permission denied)"), false, "it may still run");
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

// brook 2026-12-15: phi-personal #44 dropped the `loops` alias from foryou/index.ts on purpose; the file stayed (it still
// registers `foryou`), and every later release was refused ("tools gone: loops"). Rule: a tool is lost only when nothing
// from its file loaded after the reload and the file is still in the candidate.
test("lostTools: a tool dropped by an extension that still loads is not lost; a whole extension that failed is", async () => {
	const { lostTools } = await import("../../scripts/upgrade-check.mjs");
	const before = { tools: ["foryou", "loops", "generate_image", "pi_docs"], src: { foryou: "/r/from/foryou.ts", loops: "/r/from/foryou.ts", generate_image: "/r/from/image.ts", pi_docs: "/r/from/docs.ts" } };
	const after = { tools: ["foryou"], src: { foryou: "/r/from/foryou.ts" } };
	assert.deepEqual(lostTools(before, after, { roots: ["/r/from"], to: "/r/to", exists: f => f !== "/r/to/docs.ts" }), ["generate_image"]);
});

// brook 2026-12-21 (dev-loop, via tools): one 90 s budget for the whole check refused 890c5948 at load ~14: the reload
// alone took 84 s and nothing said where. Rule: each step has its own budget; a failure names its step, how long it took,
// and for the reload the time to the old session's shutdown, the extensions loading and session_start.
test("each step has its own budget; a slow reload says where its time went", async () => {
	const { STEP_MS, reloadPhases } = await import("../../scripts/upgrade-check.mjs");
	assert.deepEqual(Object.keys(STEP_MS), ["start", "job", "reload", "put"]);
	const { UPGRADE_CHECK_MS } = await import("../../scripts/release.mjs");
	assert.ok(UPGRADE_CHECK_MS > Object.values(STEP_MS).reduce((a, b) => a + b, 0), "release.mjs kills only above the steps' sum");
	const evs = [{ ev: "idle", t: 900 }, { ev: "shutdown", t: 1500 }, { ev: "load", t: 2000 }, { ev: "start", reason: "reload", t: 85000 }];
	assert.equal(reloadPhases(evs, 1000), "after the keys: shutdown 0.5 s, extensions loading 1.0 s, session_start 84.0 s");
	assert.equal(reloadPhases(evs.slice(0, 2), 1000), "after the keys: shutdown 0.5 s, extensions loading never, session_start never");
});
