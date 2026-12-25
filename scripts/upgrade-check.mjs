#!/usr/bin/env node
// brook 2026-12-12 ("a release must never break my running sessions again"): a release reloaded running sessions in place
// and they lost their extensions (#270). Before a candidate goes live, this starts a real pi in tmux on the CURRENT live
// release, starts a background job in it (the job tool, called by a fake model), then flips a scratch live link
// to the candidate and reloads the session the way autoreload does with a job running (/rc reload = in place). It must
// keep every tool it had (each extension that loaded before is still loaded) and PUT to the test hub after the reload.
//   node scripts/upgrade-check.mjs --from <live release dir> --to <candidate dir>
// Hermetic: scratch HOME, PHI_HOME, PHI_RELEASE_HOME and Pi agent dir; a fake hub on a spare port (never 8787); its own
// tmux socket. Exit 0 = the upgrade keeps the session whole; else one FAIL line per break (release.mjs logs the first).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isTimeout, LATE } from "./release-check.mjs";

const repo = dirname(dirname(fileURLToPath(import.meta.url)));
// .bin/pi is the bundled Pi that sessions run; dist/cli.js is the unbundled build, about twice as slow to start (12-24).
const piCli = dir => join(dir, "node_modules/.bin/pi");

/** A fake hub that records each session PUT, and a fake model: a job-tool call that starts a long job, then an answer. */
async function fakeServers(servers) {
	const puts = [];
	const hub = createServer((req, res) => { req.resume(); req.on("end", () => {
		if (req.method === "PUT" && /^\/agent\/[^/]+$/.test(req.url)) puts.push(Date.now());
		if (/\/next/.test(req.url)) return setTimeout(() => { res.writeHead(200, { "content-type": "application/json" }); res.end('{"prompts":[]}'); }, 1_000);
		res.writeHead(200, { "content-type": "application/json" }); res.end(req.url.startsWith("/api/sessions") ? "[]" : '{"ok":true}');
	}); });
	// Answer by request content, not order: other model calls (titles, summaries) may come first and must not eat the tool call.
	const served = { requests: 0, toolCall: false, noJobTool: undefined };
	const model = createServer((req, res) => { served.requests++; let body = ""; req.on("data", d => { body += d; }); req.on("end", () => {
		let msgs = [], tools = [];
		try { ({ messages: msgs = [], tools = [] } = JSON.parse(body)); } catch {}
		const last = msgs.at(-1), asked = last?.role === "user" && JSON.stringify(last.content).includes("start a long background job");
		const wantsJob = asked && tools.some(t => t.function?.name === "job");
		// brook 2026-12-21 (dev-loop): the prompt came without a job tool (phi-personal's foryou hid it in every session), and
		// the check waited out its budget on every release. Note it so the wait below ends at once, naming the cause.
		if (asked && !wantsJob) served.noJobTool = tools.map(t => t.function?.name).filter(Boolean);
		res.writeHead(200, { "content-type": "text/event-stream" });
		const chunk = (delta, finish_reason = null) => res.write(`data: ${JSON.stringify({ id: "up", object: "chat.completion.chunk", created: 0, model: "m", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		if (wantsJob) { served.toolCall = true; chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_bg", type: "function", function: { name: "job", arguments: JSON.stringify({ action: "start", command: "sleep 600" }) } }] }); chunk({}, "tool_calls"); }
		else { chunk({ role: "assistant", content: last?.role === "tool" ? "job started" : "ok" }); chunk({}, "stop"); }
		res.end("data: [DONE]\n\n");
	}); });
	for (const s of [hub, model]) { await new Promise(ok => s.listen(0, "127.0.0.1", ok)); servers.push(s); }
	return { hub, model, puts, served };
}

/** Scratch HOME with Pi settings that load the release packages behind `live` (the base, and personal/ when present), a
 *  probe extension (tool list at each session_start, tool ends, idles -> probeOut), and the pi launcher script. */
function scratchPi({ scratch, from, live, port, modelPort }) {
	const home = join(scratch, "home"), agent = join(home, ".pi/agent"), probeOut = join(scratch, "probe.jsonl");
	mkdirSync(join(agent, "phi-remote"), { recursive: true }); mkdirSync(join(home, ".phi"), { recursive: true });
	writeFileSync(join(agent, "phi-remote/token"), "u".repeat(32), { mode: 0o600 });
	writeFileSync(join(home, ".phi/knobs.json"), JSON.stringify({ "health.evening": "07:00-07:00" }));
	writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { faux: { baseUrl: `http://127.0.0.1:${modelPort}/v1`, api: "openai-completions", apiKey: "upgrade", models: [{ id: "m" }] } } }));
	const packages = [live, ...(existsSync(join(from, "personal/package.json")) ? [join(live, "personal")] : [])];
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages, quietStartup: true, radiusIntroShown: true, lastChangelogVersion: "999.0.0", defaultProvider: "faux", defaultModel: "m", compaction: { enabled: false } }));
	const probe = join(scratch, "probe.mjs");
	writeFileSync(probe, `import { appendFileSync } from "node:fs";
export default function (pi) {
	const w = o => appendFileSync(${JSON.stringify(probeOut)}, JSON.stringify({ t: Date.now(), ...o }) + "\\n");
	w({ ev: "load" }); // this extension's factory ran: extensions are loading (a reload's first sign after its teardown)
	pi.on("session_shutdown", () => w({ ev: "shutdown" }));
	// No job tool in this release (phi without pi-x): stand in for a running job, so /rc reload stays in place. Without a job it
	// restarts the process, which drops this probe.
	pi.events.on("phi:background-state:query", s => { if (!pi.getAllTools().some(t => t.name === "job")) s.running = 1; });
	pi.on("session_start", e => { const all = pi.getAllTools(); w({ ev: "start", reason: e.reason, tools: all.map(t => t.name), src: Object.fromEntries(all.map(t => [t.name, t.sourceInfo?.path ?? ""])) }); });
	pi.on("tool_execution_end", e => w({ ev: "tool", name: e.toolName, error: !!e.isError }));
	pi.on("agent_end", () => w({ ev: "idle" }));
}
`);
	const env = { HOME: home, PI_CODING_AGENT_DIR: agent, PHI_HOME: join(home, ".phi"), PHI_RELEASE_HOME: scratch, PHI_PROACTIVE_DIR: join(home, "proactive"),
		PHI_TMUX_SOCKET: join(scratch, SOCKET), // the check's own server, never the live one
		PHI_CHAT_OFF: "1", PHI_REMOTE_AUTOSTART: "1", PHI_REMOTE_PORT: String(port), PI_OFFLINE: "1",
		// tmux hands pi the caller's env (launchd: http_proxy from mls net); the fake model and hub are local, never proxied.
		NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", PATH: process.env.PATH ?? "", TERM: "xterm-256color",
		PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.HOME ?? "", "Library/Caches/ms-playwright") };
	const cli = existsSync(piCli(from)) ? piCli(from) : piCli(repo);
	const launcher = join(scratch, "pi.sh");
	writeFileSync(launcher, `${Object.entries(env).map(([k, v]) => `export ${k}=${q(v)}`).join("\n")}\ncd ${q(home)}\nexec ${q(process.execPath)} ${q(cli)} --model faux/m -e ${q(probe)} 2>${q(join(scratch, "pi.err"))}\n`);
	const events = () => { try { return readFileSync(probeOut, "utf8").trim().split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
	return { launcher, events };
}
const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;
const NO_JOB_TOOL = "pi offered the model no job tool";

/** Tools of an extension that loaded before the reload and not after it (#270). A tool is lost only when no tool comes
 *  from its source file after the reload, and that file is still in the candidate: a file gone was removed on purpose
 *  (brook 12-12: #284 removed pi_docs and every later release was refused), and an extension that still registers
 *  tools dropped this one on purpose (12-15: phi-personal #44 dropped the `loops` alias from foryou/index.ts).
 *  `before`/`after` = probe start events {tools, src: name -> file}. */
export function lostTools(before, after, { roots, to, exists = existsSync }) {
	const real = p => { try { return realpathSync(p); } catch { return p; } };
	const dirs = [...new Set(roots.flatMap(r => [r, real(r)]))].map(r => r.replace(/\/$/, "") + "/");
	const loaded = new Set(Object.values(after.src ?? {}));
	return before.tools.filter(t => !after.tools.includes(t)).filter(t => {
		const file = before.src?.[t], root = file && dirs.find(r => file.startsWith(r));
		if (file && loaded.has(file)) return false;
		return !root || exists(join(to, file.slice(root.length)));
	});
}

/** Where a reload's time went, from the probe's events after `sent` (the /rc reload keys): the old session's teardown
 *  (session_shutdown), the extensions loading (the probe's own factory runs again), the new session_start. */
export function reloadPhases(evs, sent) {
	const at = ev => evs.find(e => e.ev === ev && e.t >= sent)?.t, s = t => t ? `${((t - sent) / 1000).toFixed(1)} s` : "never";
	return `after the keys: shutdown ${s(at("shutdown"))}, extensions loading ${s(at("load"))}, session_start ${s(evs.find(e => e.ev === "start" && e.reason === "reload" && e.t >= sent)?.t)}`;
}

/** On failure: the screen, pi.err's tail, the kept scratch dir; -> why the check itself broke, if it did (else undefined). */
function report({ tmux, scratch, served, broke, log }) {
	const pane = tmux("capture-pane", "-p", "-t", "up").stdout?.trim().split("\n").filter(Boolean).slice(-8).join("\n    ");
	if (pane) log(`screen:\n    ${pane}`);
	try { const err = readFileSync(join(scratch, "pi.err"), "utf8").trim(); if (err) log(`pi.err tail:\n    ${err.slice(-1500).split("\n").join("\n    ")}`); } catch {}
	log(`scratch kept: ${scratch}`);
	if (!served || served.toolCall || !broke.some(b => b.startsWith("a background job runs"))) return undefined;
	if (served.noJobTool) return `${NO_JOB_TOOL}: a session on the live release has no job tool active (see which plugin removes it from the active tools)`;
	return served.requests ? "the fake model never got the job-tool request" : "pi never reached the fake model";
}

/** Every check's scratch folder sits in this one. Only it is listed, never the Mac's temp folder: with 377,754 entries there,
 *  one listing took 16 s to over 45 s and could use up the whole check (tools 2026-12-25). */
export const upgradeRoot = () => join(tmpdir(), "phi-upgrade");
/** Kill the tmux server of every earlier upgrade check whose process is gone. Each check's server has its socket in its own
 *  scratch folder (phi-upgrade/<pid>-*), reached only by that full path: `-L` can fall back to a live server (2026-12-24). */
export function sweepUpgradeServers({ dir = upgradeRoot(), alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } }, kill = stopServer, log = () => {} } = {}) {
	const swept = [];
	let names = []; try { names = readdirSync(dir); } catch {}
	for (const name of names) {
		const m = /^(\d+)-/.exec(name), socket = join(dir, name, SOCKET);
		if (!m || alive(Number(m[1])) || !existsSync(socket)) continue;
		// The socket is the only way to reach the server: it stays while the server may still run.
		if (!kill(socket)) { log(`could not stop the server of ${name}; its socket stays`); continue; }
		try { rmSync(socket, { force: true }); } catch {}
		swept.push(name);
	}
	return swept;
}
const SOCKET = "s"; // short: a unix socket path on macOS has at most 103 characters
/** -> whether no server is left behind this socket: stopped now, or already gone. */
export function stopServer(socket, { bin = "tmux", ms = 5_000 } = {}) {
	// eslint-disable-next-line no-restricted-syntax -- the release's own check, by full path; tests/helpers is not beside its runner copy
	const r = spawnSync(bin, ["-S", socket, "kill-server"], { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: ms, killSignal: "SIGKILL" });
	return r.status === 0 || /no server running|Connection refused|No such file/.test(r.stderr ?? "");
}

/** Run the check; -> { ok, broke: string[], broken?: string }. `broken` = the check itself failed (pi never reached the
 *  fake model, or the model never got the tool request): that says nothing about the candidate. */
/** brook 2026-12-21 (dev-loop, via tools): one 90 s budget for the whole check failed 890c5948 at load ~14 when the
 *  reload alone took 84 s. Each step has its own budget, and each step's time is logged (ok or not). The kill backstop in
 *  release.mjs (UPGRADE_CHECK_MS) is above their sum. */
export const STEP_MS = { start: 60_000, job: 45_000, reload: 90_000, put: 30_000 };
export async function upgradeCheck({ from, to, stepMs = STEP_MS, log = m => console.log(`[upgrade-check] ${m}`) }) {
	mkdirSync(upgradeRoot(), { recursive: true });
	const scratch = mkdtempSync(join(upgradeRoot(), `${process.pid}-`)), broke = [], t0 = Date.now();
	const socket = join(scratch, SOCKET);
	const tmux = (...a) => spawnSync("tmux", ["-S", socket, "-f", "/dev/null", ...a], { encoding: "utf8" });
	// brook 12-14: release.mjs kills this check at its timeout (SIGTERM), which skipped the finally below; the scratch pi
	// lived on for 2 days (alive, never registered with the live hub). Kill its tmux server on a signal too, and any
	// server left by an earlier check whose process is gone.
	const secs = since => `${((Date.now() - since) / 1000).toFixed(1)} s`;
	log("sweeping servers of earlier checks");
	log(`swept ${sweepUpgradeServers({ log }).length} (${secs(t0)})`);
	const onSignal = () => { stopServer(socket); process.exit(1); };
	process.once("SIGTERM", onSignal); process.once("SIGINT", onSignal); process.once("SIGHUP", onSignal);
	const servers = [];
	let served, broken;
	try {
		// The scratch live link points at a releases/<id> folder (autoreload follows it only from a release path).
		const rel = join(scratch, "releases");
		mkdirSync(rel, { recursive: true });
		symlinkSync(from, join(rel, "from")); symlinkSync(to, join(rel, "to"));
		const live = join(scratch, "live");
		symlinkSync(join(rel, "from"), live);

		const { hub, model, puts, served: sv } = await fakeServers(servers);
		served = sv; const port = hub.address().port;

		const { launcher, events } = scratchPi({ scratch, from, live, port, modelPort: model.address().port });
		const until = async (cond, what, ms, since = Date.now()) => {
			for (;;) {
				const v = cond(); if (v) return v;
				if (Date.now() - since > ms) throw Error(`timed out after ${Math.round(ms / 1000)} s: ${what}`);
				if (tmux("has-session", "-t", "up").status !== 0) throw Error(`pi exited while waiting for ${what}`);
				await new Promise(r => setTimeout(r, 150));
			}
		};
		// A slash command opens the completion list; its first Enter may only pick the entry, so Enter goes once more.
		const send = async text => { tmux("send-keys", "-t", "up", "-l", text); await new Promise(r => setTimeout(r, 400)); tmux("send-keys", "-t", "up", "Enter"); if (text.startsWith("/")) { await new Promise(r => setTimeout(r, 400)); tmux("send-keys", "-t", "up", "Enter"); } };
		const step = async (name, fn) => {
			const s0 = Date.now(), took = () => secs(s0);
			try { const v = await fn(); log(`ok   ${name} (${took()})`); return v ?? true; } catch (e) { broke.push(`${name}: ${e.message} (step took ${took()})`); log(`FAIL ${name}: ${e.message} (step took ${took()})`); return undefined; }
		};

		if (tmux("new-session", "-d", "-s", "up", "-x", "160", "-y", "45", `sh ${q(launcher)}`).status !== 0) throw Error("tmux would not start");
		tmux("set-option", "-t", "up", "remain-on-exit", "off");
		const before = await step("pi starts on the live release", () => until(() => events().find(e => e.ev === "start" && e.tools), "session start", stepMs.start));
		const turnEnds = () => until(() => events().some(e => e.ev === "idle"), "the turn to end", stepMs.job);
		const job = before && await (before.tools.includes("job") ? step("a background job runs", async () => {
			await new Promise(r => setTimeout(r, 500)); // the editor takes keys once the first frame is up
			await send("start a long background job");
			const e = await until(() => { if (served.noJobTool) throw Error(`${NO_JOB_TOOL} (it had: ${served.noJobTool.join(", ")})`); return events().find(e => e.ev === "tool" && e.name === "job"); }, "the job tool call", stepMs.job);
			if (e.error) throw Error("the job tool failed");
			await turnEnds();
		}) : step("a turn runs (no job tool in this release)", async () => {
			await new Promise(r => setTimeout(r, 500));
			await send("say ok");
			await turnEnds();
		}));
		const after = job && await step("the session reloads in place onto the candidate", async () => {
			const flipTmp = `${live}.tmp`; symlinkSync(join(rel, "to"), flipTmp); renameSync(flipTmp, live);
			await new Promise(r => setTimeout(r, 300));
			await send("/rc reload");
			const sent = Date.now();
			try { return await until(() => events().find(e => e.ev === "start" && e.reason === "reload"), "session_start after /rc reload", stepMs.reload); }
			catch (e) { throw Error(`${e.message}; ${reloadPhases(events(), sent)}`); }
		});
		if (after) {
			const reloadedAt = after.t;
			await step("every extension that loaded before is still loaded", () => {
				const lost = lostTools(before, after, { roots: [live, join(rel, "from"), from], to });
				if (lost.length) throw Error(`tools gone after the upgrade: ${lost.join(", ")}`);
			});
			await step("the session PUTs to the hub after the reload", () => until(() => puts.some(t => t >= reloadedAt), "a PUT after the reload", stepMs.put));
		}
		log(`steps done at ${secs(t0)}; cleaning up`);
		if (broke.length) broken = report({ tmux, scratch, served, broke, log });
	} catch (e) {
		broke.push(e.message); log(`FAIL ${e.message}`);
	} finally {
		process.off("SIGTERM", onSignal); process.off("SIGINT", onSignal); process.off("SIGHUP", onSignal);
		stopServer(socket);
		for (const s of servers) s.close();
		// pi may still be writing as tmux dies (ENOTEMPTY); a cleanup error says nothing about the candidate.
		if (!broke.length) try { rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { log(`scratch not removed: ${e.code ?? e.message}`); }
	}
	return { ok: !broke.length, broke, ...(broken ? { broken } : {}) };
}

if (import.meta.main) {
	const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
	const from = arg("--from"), to = arg("--to");
	if (!from || !to) { console.error("usage: upgrade-check.mjs --from <live release> --to <candidate>"); process.exit(2); }
	const t0 = Date.now(), { ok, broke, broken } = await upgradeCheck({ from, to });
	if (broken) { console.error(`[upgrade-check] BROKEN: ${broken} (${broke.join("; ")})`); process.exit(3); }
	if (!ok) { console.error(`[upgrade-check] FAIL: ${broke.join("; ")}`); process.exit(broke.every(isTimeout) ? LATE : 1); }
	console.log(`[upgrade-check] passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
	process.exit(0);
}
