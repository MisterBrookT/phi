#!/usr/bin/env node
// brook 2026-12-12 ("a release must never break my running sessions again"): the watch after a release goes live.
// For 10 minutes, every 30 s: the phi hub answers (/api/sessions), the phone page loads (/), and the sessions reporting
// do not drop by more than 1 against just before the flip (a session whose pid is gone exited on its own and does not
// count). A failed check flips ~/.phi/live back to the release before, holds the bad one (release.mjs --follow leaves a
// held sha alone until a newer commit), logs it, and puts one 4u item up saying which release, what failed, and that it
// was rolled back. A newer release flipping in during the watch ends it quietly.
//   node scripts/release-watch.mjs --release <dir> --previous <dir> --before '<snapshot json>'
// release.mjs takes the snapshot (sessionsSnapshot) right before the flip and starts this detached, its output in release.log.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const WATCH_MS = 10 * 60_000, EVERY_MS = 30_000, MAX_DROP = 1;
const log = m => console.log(`[release-watch] ${m}`);
const target = l => { try { return readlinkSync(l); } catch { return undefined; } };
const alive = pid => { if (!pid) return true; try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };

/** The hub's address and token: the live hub on this Mac unless the caller names another (tests). */
export function hubOf({ port = Number(process.env.PHI_REMOTE_PORT || 8787), tokenPath = join(homedir(), ".pi/agent/phi-remote/token") } = {}) {
	let token = ""; try { token = readFileSync(tokenPath, "utf8").trim(); } catch {}
	return { base: `http://127.0.0.1:${port}`, token };
}

/** Pid of each session, from the pid files every session writes (~/.phi/run/<pid>.json, otty-sync.ts writePidFile). */
export function sessionPids(runDir = join(homedir(), ".phi/run")) {
	const out = {};
	try { for (const f of readdirSync(runDir)) if (/^\d+\.json$/.test(f)) { try { const j = JSON.parse(readFileSync(join(runDir, f), "utf8")); if (j?.sessionId) out[j.sessionId] = Number(j.pid); } catch {} } } catch {}
	return out;
}

/** The registered sessions now, each with its pid when known: [{id, pid}]. Throws when the hub does not answer. */
export async function sessionsSnapshot(hub = hubOf(), runDir) {
	const res = await fetch(`${hub.base}/api/sessions`, { headers: { authorization: `Bearer ${hub.token}` }, signal: AbortSignal.timeout(5_000) });
	if (!res.ok) throw Error(`hub /api/sessions HTTP ${res.status}`);
	const pids = sessionPids(runDir);
	return (await res.json()).filter(s => !s.unregistered).map(s => ({ id: s.id, ...(pids[s.id] ? { pid: pids[s.id] } : {}) }));
}

/** What is wrong now, or "" when the hub answers, the page loads and no more than MAX_DROP of `before` stopped reporting. */
/** Failed checks in a row before a roll back. */
export const STRIKES = 2;

export async function checkOnce({ hub = hubOf(), before = [], runDir, isAlive = alive }) {
	let now;
	try { now = await sessionsSnapshot(hub, runDir); } catch (e) { return `the phi hub does not answer (${e.message})`; }
	try {
		const page = await fetch(`${hub.base}/`, { signal: AbortSignal.timeout(5_000) });
		const html = await page.text();
		if (!page.ok || !/<html/i.test(html)) return `the phone page does not load (HTTP ${page.status})`;
	} catch (e) { return `the phone page does not load (${e.message})`; }
	const ids = new Set(now.map(s => s.id));
	const expected = before.filter(s => isAlive(s.pid)); // exited on their own: not counted
	const gone = expected.filter(s => !ids.has(s.id));
	if (gone.length > MAX_DROP) return `${gone.length} of ${expected.length} sessions stopped reporting (${gone.map(s => s.id.slice(0, 8)).join(", ")})`;
	return "";
}

/** Flip live back to `previous`, hold `release` (--follow waits for a newer commit), and put up one 4u item. */
export async function rollBack({ phiHome, release, previous, why, addFourU: add4u = addFourU, restart = () => {} }) {
	const live = join(phiHome, "live"), prevLink = join(phiHome, "live.previous"), id = basename(release);
	// Lazy: release.mjs imports this file from inside its top-level await; a static import back is a cycle that never settles.
	const { flip } = await import("./release.mjs");
	flip(live, previous); flip(prevLink, release);
	const { kvSet } = await import("../plugins/core/phidb.ts");
	kvSet("release-held", id, phiHome);
	restart();
	log(`ROLLED BACK: ${id} failed after going live (${why}); live -> ${basename(previous)}; ${id} is held until a newer commit`);
	try { add4u({ phiHome, key: `release-rollback-${id}`, text: `Phi release ${id} was rolled back to ${basename(previous)}: ${why}` }); }
	catch (e) { log(`4u item not added: ${e.message}`); }
}

/** One 4u item through the intake script of the release now live (phi-personal's scripts/4u.mjs). */
export function addFourU({ phiHome, key, text }) {
	const script = join(phiHome, "live/scripts/4u.mjs");
	if (!existsSync(script)) throw Error(`no ${script}`);
	const r = spawnSync(process.execPath, [script, "add", "--source", "release", "--key", key, "--text", text], { encoding: "utf8", timeout: 30_000 });
	if (r.status !== 0) throw Error((r.stderr || `exit ${r.status}`).trim());
}

/** Watch `release` for `watchMs`; -> "ok" | "rolled back" | "replaced" (a newer release went live). */
export async function watch({ phiHome, release, previous, before, hub, runDir, watchMs = WATCH_MS, everyMs = EVERY_MS, isAlive, addFourU, restart, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
	const live = join(phiHome, "live"), end = Date.now() + watchMs;
	log(`watching ${basename(release)} for ${Math.round(watchMs / 60_000)} min (${before.length} sessions before the flip)`);
	// brook 12-12: one slow answer rolled back a healthy release (the hub was busy with the relay deploy and the deploy
	// gate's browser run). A failure must hold for STRIKES checks in a row (~1 min) before it counts.
	let strikes = 0;
	while (Date.now() < end) {
		await sleep(everyMs);
		if (target(live) !== release) { log(`${basename(release)} is no longer live; watch ends`); return "replaced"; }
		const why = await checkOnce({ hub, before, runDir, isAlive });
		if (!why) { strikes = 0; continue; }
		if (++strikes < STRIKES) { log(`check ${strikes} of ${STRIKES} failed: ${why}; checking again`); continue; }
		if (!previous || !existsSync(previous)) { log(`FAIL ${basename(release)}: ${why}; no previous release to roll back to`); return "failed"; }
		await rollBack({ phiHome, release, previous, why, addFourU, restart });
		return "rolled back";
	}
	log(`${basename(release)} held up for ${Math.round(watchMs / 60_000)} min`);
	return "ok";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
	const phiHome = process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi");
	const { restartLive } = await import("./release.mjs");
	const out = await watch({ phiHome, release: arg("--release"), previous: arg("--previous"), before: JSON.parse(arg("--before") ?? "[]"),
		restart: process.env.PHI_RELEASE_HOME ? undefined : restartLive });
	process.exit(out === "ok" || out === "replaced" ? 0 : 1);
}
