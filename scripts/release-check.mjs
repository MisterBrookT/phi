#!/usr/bin/env node
// brook 11-24 ("my iphone and ipad cannot connect ... two slots, one stable, one new, ensure the new one is fine, then
// replace"): the chain check a release must pass before it goes live. Run with the CANDIDATE's own node:
//   node <release>/scripts/release-check.mjs
// It runs the candidate's real hub (hub-service.ts) on a spare port with a scratch token, a real Pi session with the
// candidate's extensions (faux model, scratch home) that must register with that hub, a prompt sent the phone's way
// (POST /api/sessions/:id/prompt) that the session must answer, and the phone page from that hub listing the session.
// No relay, no Otty, nothing of the live Mac touched. Exit 0 = the chain works; else one line per break.
import { lstatSync, mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// brook 12-10: "candidate Pi session starts" failed once with only "Invalid URL" and no clue where. A failed start
// now logs its stack and any URL in it (secrets redacted), is cleaned up, and is retried once before refusing.
export const redact = s => String(s)
	.replace(/(#|[?&])(token|key|secret|auth|password)=[^&\s"']+/gi, "$1$2=***")
	.replace(/(\/\/)[^/@\s"']+@/g, "$1***@")
	.replace(/(Bearer\s+)\S+/gi, "$1***")
	.replace(/\b[A-Za-z0-9_-]{32,}\b/g, "***");
export function describeError(e) {
	const urls = new Set();
	for (let c = e, n = 0; c && n < 5; c = c.cause, n++) { if (c.input) urls.add(String(c.input)); for (const m of String(c.message ?? c).matchAll(/(?!file:)[a-z][a-z0-9+.-]*:\/\/[^\s"'),]+/gi)) urls.add(m[0]); }
	const cause = e?.cause ? `\ncause: ${e.cause.stack ?? e.cause}` : "";
	return redact(`${e?.stack ?? e}${cause}${urls.size ? `\nurl: ${[...urls].join(", ")}` : ""}`);
}
/** Exit code of a check that only ran out of time: no verdict on the candidate; release.mjs tries the same pair later. */
export const LATE = 4;
/** A step's failure that is only a wait running out (ours: "timed out", Playwright's: "Timeout 15000ms exceeded"). */
export const isTimeout = why => /\btimed out\b|\bTimeout \d+ms exceeded/.test(why);
export async function startWithRetry(start, { attempts = 2, log = () => {} } = {}) {
	for (let i = 1; ; i++) {
		// A start that throws has nothing to stop: startRecordedPi restores env and removes its scratch home itself.
		try { return await start(); } catch (e) {
			log(`attempt ${i}/${attempts} failed:\n${describeError(e)}`);
			if (i >= attempts) throw e;
		}
	}
}

if (process.argv[1] && fileURLToPath(import.meta.url) === (await import("node:fs")).realpathSync(process.argv[1])) await main();

async function main() {
// The Pi recorder swaps HOME for a scratch one; Playwright must still find this Mac's browsers.
process.env.PLAYWRIGHT_BROWSERS_PATH ??= join(process.env.HOME ?? "", "Library/Caches/ms-playwright");
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const BUDGET_MS = 60_000, t0 = Date.now(), broke = [], running = new Map();
const log = m => console.log(`[release-check] ${m}`);
const secs = since => `${((Date.now() - since) / 1000).toFixed(1)} s`;
// Out of time: every step that did not finish is named with how long it had run.
const kill = setTimeout(() => {
	const open = [...running].map(([name, since]) => `${name} (${secs(since)}, not finished)`);
	console.error(`[release-check] FAIL: ${[...broke, `over ${BUDGET_MS / 1000} s${open.length ? `: ${open.join(", ")}` : ""}`].join("; ")}`);
	process.exit(broke.every(isTimeout) ? LATE : 1);
}, BUDGET_MS);
const until = async (cond, ms, what) => { const end = Date.now() + ms; for (;;) { const v = await cond(); if (v) return v; if (Date.now() > end) throw Error(`timed out: ${what}`); await new Promise(r => setTimeout(r, 100)); } };
const step = async (name, fn) => {
	const since = Date.now(); running.set(name, since);
	try { const v = await fn(); log(`ok   ${name} (${secs(since)})`); return v; }
	catch (e) { const why = redact(e.message); broke.push(`${name}: ${why}`); log(`FAIL ${name}: ${why} (${secs(since)})`); }
	finally { running.delete(name); }
};

// The hub and session resolve their token path at import. Give both a disposable home first.
const scratch = mkdtempSync(join(realpathSync(tmpdir()), "phi-release-"));
const original = lstatSync(scratch, { bigint: true });
process.once("exit", () => {
	const current = lstatSync(scratch, { bigint: true, throwIfNoEntry: false });
	if (current?.isDirectory() && current.dev === original.dev && current.ino === original.ino)
		rmSync(scratch, { recursive: true, force: true });
});
const agent = join(scratch, ".pi/agent");
Object.assign(process.env, { HOME: scratch, PI_CODING_AGENT_DIR: agent, PHI_HOME: join(scratch, ".phi"), PHI_PROACTIVE_DIR: join(scratch, "proactive"), PHI_TMUX_SOCKET: join(scratch, "s") }); // its own tmux server, never the live one
const { remoteTokenPath: tokenPath, readRemoteToken } = await import("../plugins/core/hub-paths.ts");
if (tokenPath !== join(agent, "phi-remote/token")) throw Error("release check requires a scratch token path");
const token = await readRemoteToken(tokenPath);

// The service is started through the ~/.phi/live symlink (svkit). Run that way it must stay up, not exit at once
// (brook 11-24: a main-guard compared the link path with the real path, so the hub quit with exit 0 in a loop).
// brook 12-09 (Goal 2, merge -> live under 40 s): its 2.5 s wait runs alongside the other steps, awaited before finish.
const symlinkCheck = step("hub-service stays up when started through a symlink", async () => {
	const { symlinkSync } = await import("node:fs"); const { spawn } = await import("node:child_process");
	const link = join(scratch, "live"); symlinkSync(root, link);
	const child = spawn(process.execPath, [join(link, "plugins/remote/hub/hub-service.ts"), "--worker"], { stdio: ["ignore", "ignore", "pipe", "ipc"] });
	const exited = await new Promise(res => { const t = setTimeout(() => res(false), 2500); child.once("exit", code => { clearTimeout(t); res(`exited ${code}`); }); });
	child.kill("SIGKILL");
	if (exited) throw Error(`hub-service ${exited} right away`);
});
const { startHubService } = await import(join(root, "plugins/remote/hub/hub-service.ts"));
const hubSvc = await step("candidate hub starts", () => startHubService({ port: 0, tokenPath, transports: [], ottySync: false, reopen: false, cover: false, jobs: false, eventCap: false, watchCode: false, log: () => {} }));
if (!hubSvc) { await symlinkCheck; return finish(); }
const base = `http://127.0.0.1:${hubSvc.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
const sessions = async () => (await fetch(`${base}/api/sessions`, { headers })).json();
process.env.PHI_REMOTE_PORT = String(hubSvc.port);

const { startRecordedPi } = await import(join(root, "tests/helpers/tui-recorder.mjs"));
const { fauxAssistantMessage } = await import("@earendil-works/pi-ai");
const r = await step("candidate Pi session starts", () => startWithRetry(() => startRecordedPi({ scratchRoot: scratch, tools: null, env: { PHI_REMOTE_AUTOSTART: "1" }, beforeStart: home => {
	const d = join(home, ".pi/agent/phi-remote"); mkdirSync(d, { recursive: true }); writeFileSync(join(d, "token"), token, { mode: 0o600 });
} }), { log }));
let id;
if (r) {
	r.runtime.session.agent.state.model = r.faux.getModel();
	id = await step("the session registers with the hub", () => until(async () => (await sessions()).find(s => !s.unregistered)?.id, 20_000, "a registered session"));
	if (id) await step("a phone prompt is answered", async () => {
		r.faux.setResponses([fauxAssistantMessage("release-pong")]);
		const res = await fetch(`${base}/api/sessions/${encodeURIComponent(id)}/prompt`, { method: "POST", headers, body: JSON.stringify({ text: "release-ping" }) });
		if (!res.ok) throw Error(`prompt HTTP ${res.status}`);
		await until(async () => JSON.stringify(await (await fetch(`${base}/api/sessions/${encodeURIComponent(id)}?after=0`, { headers })).json()).includes("release-pong"), 15_000, "the answer on the hub");
	});
	if (id) await step("the phone page lists the session", async () => {
		const { chromium } = await import("playwright");
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage({ viewport: { width: 1180, height: 820 }, hasTouch: true });
			const errors = []; page.on("pageerror", e => errors.push(e.message));
			await page.goto(`${base}/#token=${token}`);
			await page.waitForSelector(`#sessions [data-id="${id}"]`, { timeout: 15_000 });
			if (errors.length) throw Error(`page error: ${errors[0]}`);
		} finally { await browser.close(); }
	});
}
if (broke.length && r) { try { const { readFileSync } = await import("node:fs"); log("session log: " + readFileSync(join(r.home, ".pi/agent/phi-remote/relay.log"), "utf8").slice(-600)); } catch (e) { log("no session log: " + e.message); } }
await r?.stop?.();
await symlinkCheck;
finish();

async function finish() {
	await hubSvc?.close?.().catch(() => {});
	clearTimeout(kill);
	const s = ((Date.now() - t0) / 1000).toFixed(1);
	if (broke.length) { console.error(`[release-check] FAIL in ${s} s:\n  - ${broke.join("\n  - ")}`); process.exit(broke.every(isTimeout) ? LATE : 1); }
	log(`passed in ${s} s`); process.exit(0);
}
}
