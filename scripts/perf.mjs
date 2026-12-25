#!/usr/bin/env node
// brook 12-19 (perf-bench): "a small phi performance benchmark, run nightly, numbers tracked over time, red when one
// regresses (+20% over its 7-day median)". Each part on its own stack, median of RUNS runs, headless only (no window):
//   mac   phi-mac `--run /usr/bin/true` start + max RSS (proxy: the Tauri window start is not measured, it would open a window)
//   hub   startHubService start, p50/p95 of GET /api/sessions and /api/groups with 20 fake sessions, RSS after 200 requests
//   page  /v1/ and /v2/ first paint, first contentful paint, composer key-to-painted (headless Chromium)
//   phone a heavy fixed session on an iPhone-sized page, CPU slowed 4x: page load to first message, longest freeze
//   pi    `pi --version` and `pi --list-models` (with phi's extensions) wall time, like `npm run bench`
//   term  v2 terminal tab on a real pty running `cat`: key to echoed char in the buffer, painted (next frame)
// Usage: node scripts/perf.mjs [--json] [--append] [--mac <phi-mac binary>]. --append adds tonight's row to ~/.phi/perf.jsonl
// (trimmed to 60 days) and prints the verdict lines (scripts/perf-rule.mjs). The nightly runs it with --append.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, loadavg, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { median, parseHistory, perfLines, trimHistory } from "./perf-rule.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
export const PERF_FILE = process.env.PHI_PERF ?? join(homedir(), ".phi/perf.jsonl");
const RUNS = Number(process.env.PHI_PERF_RUNS ?? 3);
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const p95 = xs => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)]; };
const r1 = x => x == null ? null : Math.round(x * 10) / 10;
const ms = t0 => performance.now() - t0;
const token = "p".repeat(32);

// A temp home: no part may read or write brook's ~/.phi or ~/.pi (the hub and term host write state there).
const realHome = homedir();
let home = "";
const isolate = () => (home = mkdtempSync(join(tmpdir(), "phi-perf-home-")), Object.assign(process.env, { HOME: home, PHI_HOME: join(home, ".phi"), PI_CODING_AGENT_DIR: join(home, ".pi/agent"), PHI_PACKAGES: "", PLAYWRIGHT_BROWSERS_PATH: process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(realHome, "Library/Caches/ms-playwright") }));

function macPart(bin) {
	if (!bin || !existsSync(bin)) throw new Error(`no phi-mac binary (${bin ?? "pass --mac"})`);
	const start = [], rss = [];
	for (let i = 0; i < RUNS; i++) {
		const t0 = performance.now(), r = spawnSync("/usr/bin/time", ["-l", bin, "--run", "/usr/bin/true"], { encoding: "utf8" });
		start.push(ms(t0));
		if (r.status !== 0) throw new Error(`phi-mac --run /usr/bin/true exit ${r.status}`);
		rss.push(Number(/(\d+)\s+maximum resident set size/.exec(r.stderr)?.[1] ?? NaN) / 1048576);
	}
	return { "mac.runStartMs": r1(median(start)), "mac.runRssMb": r1(median(rss)) };
}

async function hubPart() {
	const { startHubService } = await import("../plugins/remote/hub/hub-service.ts");
	const tokenPath = join(home, "token"); writeFileSync(tokenPath, token);
	const startMs = [], sess = [], groups = [], rss = [];
	for (let run = 0; run < RUNS; run++) {
		const t0 = performance.now();
		const svc = await startHubService({ port: 0, tokenPath, transports: [], ottySync: false, reopen: false, cover: false, watchCode: false, jobs: false, eventCap: false, mcpPort: false, net: { script: false, watchMs: false }, log: () => {} });
		startMs.push(ms(t0));
		const base = `http://127.0.0.1:${svc.port}`, headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
		for (let i = 0; i < 20; i++) await fetch(`${base}/agent/s${i}`, { method: "PUT", headers, body: JSON.stringify({ name: `session ${i}`, cwd: "/tmp", busy: i % 3 === 0, messages: [{ id: "u", role: "user", text: "hi" }] }) });
		const time = async path => { const t = performance.now(), r = await fetch(base + path, { headers }); await r.text(); if (!r.ok) throw new Error(`${path} ${r.status}`); return ms(t); };
		const s = [], g = [];
		for (let i = 0; i < 100; i++) { s.push(await time("/api/sessions")); g.push(await time("/api/groups")); }
		sess.push(s); groups.push(g); rss.push(process.memoryUsage().rss / 1048576);
		await svc.close();
	}
	const mid = a => median(a.map(median)), mid95 = a => median(a.map(p95));
	return { "hub.coldStartMs": r1(startMs[0]), "hub.startMs": r1(median(startMs)), "hub.sessionsP50Ms": r1(mid(sess)), "hub.sessionsP95Ms": r1(mid95(sess)), "hub.groupsP50Ms": r1(mid(groups)), "hub.groupsP95Ms": r1(mid95(groups)), "hub.rssAfter200Mb": r1(median(rss)) };
}

// In the page: key event time, then the first frame after the change shows (double rAF: the frame that paints it).
const KEY_PROBE = `window.__keyProbe=(check)=>new Promise((res,rej)=>{let t0;setTimeout(()=>rej(new Error("no echo in 5 s")),5000);addEventListener('keydown',()=>{t0=performance.now()},{capture:true,once:true});
  const tick=()=>{if(t0!=null&&check())requestAnimationFrame(()=>requestAnimationFrame(()=>res(performance.now()-t0)));else requestAnimationFrame(tick)};requestAnimationFrame(tick)})`;

/** Press z and time it. The page listens before the key goes out: sent together, the key could arrive first and the probe
 * then waited 5 s for a key it had missed (1 of 75 presses, 2026-12-25). */
export async function timeKey(page, check) {
	await page.evaluate(`void (window.__probe = window.__keyProbe(${check}))`);
	const shown = page.evaluate(() => window.__probe);
	await page.keyboard.press("z");
	return shown;
}

async function pagePart(browser, base, termOnly = false) {
	const out = {};
	for (const v of termOnly ? [] : ["v1", "v2"]) {
		const fp = [], fcp = [], key = [];
		for (let i = 0; i < RUNS; i++) {
			const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
			await page.goto(`${base}/${v}/#token=${token}`, { waitUntil: "load" });
			const paints = await page.evaluate(() => new Promise(r => setTimeout(() => r(Object.fromEntries(performance.getEntriesByType("paint").map(e => [e.name, e.startTime]))), 300)));
			fp.push(paints["first-paint"]); fcp.push(paints["first-contentful-paint"]);
			if (v === "v1") {
				await page.locator("#input").waitFor({ state: "attached" });
				await page.evaluate(() => { const i = document.querySelector("#input"); i.hidden = false; i.focus(); });
				await page.evaluate(KEY_PROBE);
				key.push(await timeKey(page, () => document.querySelector("#input").value.endsWith("z")));
			}
			await page.close();
		}
		Object.assign(out, { [`page.${v}.firstPaintMs`]: r1(median(fp)), [`page.${v}.fcpMs`]: r1(median(fcp)) }, key.length ? { [`page.${v}.keyToPaintMs`]: r1(median(key)) } : {});
	}
	return out;
}

async function phonePart(browser, base) {
	const { heavySession, measurePayloads, measureRender } = await import("../tests/helpers/remote-perf.mjs");
	await measurePayloads(base, token, heavySession());
	const runs = []; for (let i = 0; i < RUNS; i++) runs.push(await measureRender(browser, base, token));
	return { "phone.firstMessageMs": r1(median(runs.map(r => r.firstMessageMs))), "phone.longestTaskMs": r1(median(runs.map(r => r.longestTaskMs))) };
}

async function termPart(browser) {
	const { startRemoteHub } = await import("../plugins/remote/hub/remote-hub.ts");
	const hub = await startRemoteHub({ token, port: 0, transports: [], termSocket: join(home, "term.sock") }), base = `http://127.0.0.1:${hub.port}`;
	try {
		const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
		await page.goto(`${base}/v2/#token=${token}`);
		await page.waitForFunction(() => document.body.dataset.ready === "1", null, { timeout: 30000 });
		await page.evaluate(() => window.__newTab({ cwd: "/tmp" }));
		const zs = () => page.evaluate(() => { const tab = [...window.__tabs.values()].find(x => x.el.classList.contains("on")), b = tab?.t?.buffer?.active; let n = 0; for (let y = 0; b && y < b.length; y++) n += (b.getLine(y)?.translateToString(true).match(/z/g) || []).length; return n; });
		await page.waitForFunction(() => [...window.__tabs.values()].some(x => x.t?.buffer), null, { timeout: 15000 });
		await page.waitForTimeout(1500); // the shell's first prompt
		await page.keyboard.type("stty raw -echo; cat\n"); // only cat echoes: one z typed = one z shown
		await page.waitForTimeout(1000);
		await page.evaluate(KEY_PROBE);
		const key = [];
		for (let i = 0; i < RUNS + 2; i++) {
			const before = await zs();
			await page.evaluate(n => { window.__want = n; }, before + 1);
			key.push(await timeKey(page, () => { const tab = [...window.__tabs.values()].find(x => x.el.classList.contains("on")), b = tab.t.buffer.active; let n = 0; for (let y = 0; y < b.length; y++) n += (b.getLine(y)?.translateToString(true).match(/z/g) || []).length; return n >= window.__want; }));
		}
		await page.close();
		return { "term.keyEchoMs": r1(median(key.slice(1))) };
	} finally { await fetch(`${base}/api/term/quit`, { method: "POST", headers: { authorization: `Bearer ${token}` } }).catch(() => {}); await hub.close(); }
}

export function startupCpuMs(text) {
	const values = [...text.matchAll(/^(user|sys)\s+(\d+(?:\.\d+)?)\s*$/gm)];
	const user = values.find(m => m[1] === "user"), sys = values.find(m => m[1] === "sys");
	return user && sys ? r1(1000 * (Number(user[2]) + Number(sys[2]))) : null;
}

async function timedStartup(pi, args, { cwd, timeout, env }) {
	const timing = join(cwd, "timing");
	rmSync(timing, { force: true });
	const t0 = performance.now();
	await new Promise((resolve, reject) => {
		const child = spawn("/usr/bin/time", ["-p", "-o", timing, pi, ...args], { cwd, env: { ...env, LC_ALL: "C" }, stdio: "ignore", detached: true });
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			try { process.kill(-child.pid, "SIGKILL"); } catch (error) { if (error.code !== "ESRCH") reject(error); }
		}, timeout);
		child.once("error", error => { clearTimeout(timer); reject(error); });
		child.once("close", (code, signal) => {
			clearTimeout(timer);
			if (timedOut) reject(new Error("Pi startup timed out"));
			else if (code !== 0) reject(new Error(`Pi startup failed (${code ?? signal})`));
			else resolve();
		});
	});
	const wallMs = ms(t0);
	return { wallMs, cpuMs: existsSync(timing) ? startupCpuMs(readFileSync(timing, "utf8")) : null };
}

export async function piPart(samples, { runs = RUNS, run = timedStartup } = {}) {
	const pi = join(root, "node_modules/.bin/pi"), cwd = mkdtempSync(join(tmpdir(), "phi-perf-pi-"));
	const env = { ...process.env, HOME: realHome, PI_CODING_AGENT_DIR: join(realHome, ".pi/agent"), PHI_HOME: join(realHome, ".phi") };
	delete env.PHI_PACKAGES;
	const cases = {
		"pi.versionMs": ["--version"],
		"pi.naiveStartMs": ["--no-extensions", "--list-models", "openai-codex"],
		"pi.phiStartMs": ["--list-models", "openai-codex"],
	};
	const wall = Object.fromEntries(Object.keys(cases).map(key => [key, []]));
	try {
		for (let i = 0; i < runs; i++) for (const [key, args] of Object.entries(cases)) {
			const { wallMs, cpuMs } = await run(pi, args, { cwd, timeout: 60_000, env });
			wall[key].push(wallMs);
			(samples[key] ??= []).push({ wallMs: r1(wallMs), cpuMs });
		}
		return Object.fromEntries(Object.entries(wall).map(([key, values]) => [key, r1(median(values))]));
	} finally { rmSync(cwd, { recursive: true, force: true }); }
}

/** Every part; a failed part becomes null metrics plus a note (the nightly skips it). */
export async function measure({ mac } = {}) {
	const metrics = {}, piSamples = {}, notes = [], load = loadavg()[0];
	const part = async (name, keys, f) => { if (process.env.PHI_PERF_DEBUG) console.error(`part ${name}`); try { Object.assign(metrics, await f()); } catch (e) { for (const k of keys) metrics[k] = null; notes.push(`${name}: ${String(e?.message ?? e).split("\n")[0]}`); } };
	const only = process.env.PHI_PERF_ONLY, want = n => !only || only.split(",").includes(n);
	if (want("pi")) await part("pi", ["pi.versionMs", "pi.naiveStartMs", "pi.phiStartMs"], () => piPart(piSamples));
	if (want("mac")) await part("mac", ["mac.runStartMs", "mac.runRssMb"], () => macPart(mac));
	isolate();
	if (want("hub")) await part("hub", ["hub.coldStartMs", "hub.startMs", "hub.sessionsP50Ms", "hub.sessionsP95Ms", "hub.groupsP50Ms", "hub.groupsP95Ms", "hub.rssAfter200Mb"], hubPart);
	const { chromium } = await import("playwright"), browser = await chromium.launch();
	try {
		const { startRemoteHub } = await import("../plugins/remote/hub/remote-hub.ts");
		const hub = await startRemoteHub({ token, port: 0, transports: [] });
		if (want("page")) await part("page", ["page.v1.firstPaintMs", "page.v1.fcpMs", "page.v1.keyToPaintMs", "page.v2.firstPaintMs", "page.v2.fcpMs"], () => pagePart(browser, `http://127.0.0.1:${hub.port}`));
		if (want("phone")) await part("phone", ["phone.firstMessageMs", "phone.longestTaskMs"], () => phonePart(browser, `http://127.0.0.1:${hub.port}`));
		await hub.close();
		if (want("term")) await part("term", ["term.keyEchoMs"], () => termPart(browser));
	} finally { await browser.close(); }
	return { at: new Date().toISOString(), load: r1(load), loadAfter: r1(loadavg()[0]), runs: RUNS, metrics, notes, ...(want("pi") && { piSamples }) };
}

/** Append tonight's row, keep 60 days, return the verdict lines. */
export function record(row, file = PERF_FILE, now = Date.now()) {
	let rows = []; try { rows = parseHistory(readFileSync(file, "utf8")); } catch {}
	const kept = trimHistory([...rows, row], now);
	mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, kept.map(r => JSON.stringify(r) + "\n").join(""));
	return perfLines(kept, row);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const defaultMac = join(realHome, ".phi/cache/phi-mac-target/release/phi-mac");
	process.on("exit", () => { if (home) try { rmSync(home, { recursive: true, force: true }); } catch {} });
	const row = await measure({ mac: arg("--mac") ?? defaultMac });
	if (process.argv.includes("--json")) console.log(JSON.stringify(row, null, 1));
	else for (const [k, v] of Object.entries(row.metrics)) console.log(`${k.padEnd(24)} ${v ?? "failed"}`);
	if (row.notes.length) console.log(`notes: ${row.notes.join("; ")}`);
	if (process.argv.includes("--append")) for (const l of record(row)) console.log(l);
	process.exit(0);
}
