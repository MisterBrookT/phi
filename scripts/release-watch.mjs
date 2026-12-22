#!/usr/bin/env node
// brook 2026-12-12 ("a release must never break my running sessions again"): the watch after a release goes live.
// For 10 minutes, every 30 s: the phi hub answers (/api/sessions), the phone page loads (/), and every session registered
// just before the flip is back within MISSING_MS of dropping out (a reload drops it for seconds; a session whose pid is
// gone exited on its own and does not count). brook 12-14: while the Mac is overloaded (release-gate.mjs overloaded) a
// check is not judged (a hub timeout at load 36 is the machine, not the release); the window grows by the skipped time. A failed check flips ~/.phi/live back to the release before, holds the bad one (release.mjs --follow leaves a
// held sha alone until a newer commit), logs it, and puts one 4u item up saying which release, what failed, and that it
// was rolled back. A newer release flipping in during the watch ends it quietly.
//   node scripts/release-watch.mjs --release <dir> --previous <dir> --before '<snapshot json>'
// release.mjs takes the snapshot (sessionsSnapshot) right before the flip and starts this detached, its output in release.log.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export const WATCH_MS = 10 * 60_000, EVERY_MS = 30_000, MISSING_MS = 2 * 60_000, MAX_WATCH_MS = 30 * 60_000;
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
	return (await res.json()).filter(s => !s.unregistered).map(s => ({ id: s.id, ...(s.name ? { name: s.name } : {}), ...(s.stale ? { stale: true } : {}), ...(pids[s.id] ? { pid: pids[s.id] } : {}) }));
}

/** Failed checks in a row before a roll back. */
export const STRIKES = 2;

/** "" when the phone page loads, else why not. */
async function pageProblem(hub) {
	try {
		const page = await fetch(`${hub.base}/`, { signal: AbortSignal.timeout(5_000) });
		const html = await page.text();
		return !page.ok || !/<html/i.test(html) ? `the phone page does not load (HTTP ${page.status})` : "";
	} catch (e) { return `the phone page does not load (${e.message})`; }
}

/** brook 12-14 (false rollback of 491be5cd): a session with no session file (in memory) gets a new id on every reload, in
 *  the same process; matched by id alone it never came back. A session of `before` reports when its id or its pid does. */
function isReporting(sessions) {
	const ids = new Set(sessions.map(s => s.id)), pids = new Set(sessions.map(s => s.pid).filter(Boolean));
	return s => ids.has(s.id) || (!!s.pid && pids.has(s.pid));
}

// An already-stale row is neutral until it recovers, but still must not disappear while its Pi is alive.
function reportStatus(sessions, recovered) {
	const any = isReporting(sessions), fresh = isReporting(sessions.filter(s => !s.stale));
	return s => {
		if (fresh(s)) { recovered.add(s.id); return true; }
		return s.stale && !recovered.has(s.id) && any(s);
	};
}

/** What is wrong now, or "": the hub answers, the page loads, and no session of `before` has been missing for `missingMs`.
 *  `missing` (id -> first seen missing, ms) carries across checks; a session back is removed from it. */
export async function checkOnce({ hub = hubOf(), before = [], runDir, isAlive = alive, missing = new Map(), recovered = new Set(), now = Date.now(), missingMs = MISSING_MS }) {
	let sessions;
	try { sessions = await sessionsSnapshot(hub, runDir); } catch (e) { return `the phi hub does not answer (${e.message})`; }
	const page = await pageProblem(hub);
	if (page) return page;
	const reporting = reportStatus(sessions, recovered);
	for (const s of before) {
		if (reporting(s) || !isAlive(s.pid)) missing.delete(s.id); // back, or exited on its own: not counted
		else if (!missing.has(s.id)) missing.set(s.id, now);
	}
	const lost = [...missing].filter(([, at]) => now - at >= missingMs).map(([id]) => id);
	// Full ids and names: 8 characters named the wrong session (ml and tool both start 01a273bd, started the same second).
	const label = id => { const s = before.find(b => b.id === id); return s?.name ? `${s.name} ${id}` : id; };
	if (lost.length) return `${lost.length} of ${before.length} sessions not back within ${Math.round(missingMs / 60_000)} min (${lost.map(label).join(", ")})`;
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
	kvSet("release-flipped-at", Date.now(), phiHome); // a rollback reloads every session too: it counts toward release.everyMin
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

/** A slow hub under load is the machine, not the release (12-14: two rollbacks at load 30-36): not judged ("" = hold). */
function judged(why, busy) {
	if (!why || !/does not answer|does not load/.test(why)) return why;
	const over = busy();
	if (over) { log(`not judging: ${why} while ${over}`); return ""; }
	return why;
}

/** Watch `release` for `watchMs`; -> "ok" | "rolled back" | "replaced" (a newer release went live). `busy()` -> a reason
 *  the machine is overloaded (or ""): that check is skipped and the window grows by it, up to `maxMs`. `sleep`/`now`: a
 *  test passes a fake clock so the window costs no wall time. */
export async function watch({ phiHome, release, previous, before, hub, runDir, watchMs = WATCH_MS, everyMs = EVERY_MS, maxMs = MAX_WATCH_MS, missingMs = MISSING_MS, isAlive, addFourU, restart, busy = () => "", sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
	const live = join(phiHome, "live"), start = now();
	let end = start + watchMs;
	log(`watching ${basename(release)} for ${Math.round(watchMs / 60_000)} min (${before.length} sessions before the flip)`);
	// brook 12-12: one slow answer rolled back a healthy release (the hub was busy with the relay deploy and the deploy
	// gate's browser run). A failure must hold for STRIKES checks in a row (~1 min) before it counts.
	let strikes = 0, last = now();
	const missing = new Map(), recovered = new Set();
	while (now() < end) {
		await sleep(everyMs);
		if (target(live) !== release) { log(`${basename(release)} is no longer live; watch ends`); return "replaced"; }
		const over = busy();
		if (over) { end = Math.min(start + maxMs, end + (now() - last)); last = now(); log(`not judging: ${over}`); continue; }
		last = now();
		const why = await judged(await checkOnce({ hub, before, runDir, isAlive, missing, recovered, missingMs, now: now() }), busy);
		if (!why) { strikes = 0; continue; }
		if (++strikes < STRIKES) { log(`check ${strikes} of ${STRIKES} failed: ${why}; checking again`); continue; }
		if (!previous || !existsSync(previous)) { log(`FAIL ${basename(release)}: ${why}; no previous release to roll back to`); return "failed"; }
		await rollBack({ phiHome, release, previous, why, addFourU, restart });
		return "rolled back";
	}
	log(`${basename(release)} held up for ${Math.round((now() - start) / 60_000)} min`);
	return "ok";
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
	const phiHome = process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi");
	const { restartLive } = await import("./release.mjs");
	const { overloaded, releaseKnobs } = await import("./release-gate.mjs");
	const { loadPerCpu } = await releaseKnobs().catch(() => ({ loadPerCpu: 2 }));
	const out = await watch({ phiHome, release: arg("--release"), previous: arg("--previous"), before: JSON.parse(arg("--before") ?? "[]"),
		busy: () => overloaded({ perCpu: loadPerCpu }), restart: process.env.PHI_RELEASE_HOME ? undefined : restartLive });
	if (arg("--flip") && (out === "ok" || out === "failed")) {
		const { watchResult } = await import("../plugins/core/release-status.ts");
		watchResult(phiHome, basename(arg("--release")), out === "ok" ? "stable" : "failed", arg("--flip"));
	}
	process.exit(out === "ok" || out === "replaced" ? 0 : 1);
}
