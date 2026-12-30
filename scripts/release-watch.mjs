#!/usr/bin/env node
// brook 2026-12-12 ("a release must never break my running sessions again"): the watch after a release goes live.
// For 10 minutes, every 30 s: the phi hub answers (/api/sessions), the phone page loads (/), and every session registered
// just before the flip is back within MISSING_MS of dropping out (a reload drops it for seconds; a session whose pid is
// gone exited on its own and does not count). brook 12-14: while the Mac is overloaded (release-gate.mjs overloaded) a
// check is not judged (a hub timeout at load 36 is the machine, not the release); the window grows by the skipped time. A failed check flips ~/.phi/live back to the release before, holds the bad one (release.mjs --follow leaves a
// held sha alone until a newer commit), logs it, and notes it in phi.db (noteRollback) until a later
// release holds up. A newer release flipping in during the watch ends it quietly.
//   node scripts/release-watch.mjs --release <dir> --previous <dir> --before '<snapshot json>' [--merged <ms> --live <ms>]
// It also logs once how long from the merge until every alive Pi loads from the release (kv release-merge-to-sessions).
// release.mjs takes the snapshot (sessionsSnapshot) right before the flip and starts this detached, its output in release.log.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { runFiles } from "../plugins/core/run-files.ts";
import { tmuxServer } from "../plugins/core/tmux-server.ts";

export const WATCH_MS = 10 * 60_000, EVERY_MS = 30_000, MISSING_MS = 2 * 60_000, MAX_WATCH_MS = 30 * 60_000;
const log = m => console.log(`[release-watch] ${m}`);
const target = l => { try { return readlinkSync(l); } catch { return undefined; } };
const alive = pid => { if (!pid) return true; try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };

/** The hub's address and token: the live hub on this Mac unless the caller names another (tests). */
export function hubOf({ port = Number(process.env.PHI_REMOTE_PORT || 8787), tokenPath = join(homedir(), ".pi/agent/phi-remote/token") } = {}) {
	let token = ""; try { token = readFileSync(tokenPath, "utf8").trim(); } catch {}
	return { base: `http://127.0.0.1:${port}`, token };
}

const RUN = join(homedir(), ".phi/run");
/** Sessions whose Pi is gone but left its file (~/.phi/run/<pid>.json, session/run-file.ts): it crashed. */
function crashed(runDir, running) {
	const out = new Set(), pids = new Set(running.map(f => f.pid)), ids = new Set(running.map(f => f.record?.sessionId));
	try { for (const f of readdirSync(runDir)) if (/^\d+\.json$/.test(f) && !pids.has(Number.parseInt(f, 10))) { try { const id = JSON.parse(readFileSync(join(runDir, f), "utf8"))?.sessionId; if (id && !ids.has(id)) out.add(id); } catch {} } } catch {}
	return out;
}

/** Every alive Pi process from its run file: [{pid, root, loadedAt}] (root: the release folder it loads from). */
const runProcesses = (runDir, processes) => runFiles(runDir, processes).filter(f => f.record)
	.map(({ pid, record: r }) => ({ ...(r.oneShot ? { oneShot: true } : {}), pid, root: r.root, loadedAt: Number(r.loadedAt) }));

/** The pids of the panes in Phi's tmux server (each of Phi's Pis is one); undefined when tmux does not answer. */
function phiPanes() {
	try { return new Set(execFileSync("tmux", ["-N", ...tmuxServer(), "list-panes", "-a", "-F", "#{pane_pid}"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter(Boolean).map(Number)); } catch { return undefined; }
}

/** kv row of merge-to-sessions times: [{sha, merged, live, allOn, n}], the last 20; allOn null = not all on it by the watch's end. */
export const MERGE_TO_SESSIONS = "release-merge-to-sessions";
const real = p => { try { return realpathSync(p); } catch { return p; } };

/** brook 2026-12-25 (milestone 2, "merge to live in 3 min"): when every alive session loads from `release` (a one-shot
 *  worker keeps its release until its task ends, so it does not count; nor does a Pi outside Phi's tmux server, such as one
 *  in VS Code, which nothing of ours reloads; when tmux does not answer, every Pi counts), log once how long
 *  from the merge (times from loadedAt, not from when this noticed) and record it. -> true once recorded. */
export function mergeToSessions({ phiHome, release, merged, live, runDir = RUN, isAlive = alive, starts, panes = phiPanes, final = false }) {
	const inPhi = panes(), want = real(release), sha = basename(release);
	const procs = runProcesses(runDir, { alive: isAlive, starts }).filter(p => !p.oneShot && (!inPhi || inPhi.has(p.pid))), off = procs.filter(p => !p.root || real(p.root) !== want);
	const s = ms => Math.round(ms / 1000);
	let allOn = null;
	if (!off.length && procs.length) {
		allOn = Math.max(...procs.map(p => p.loadedAt));
		log(`${sha}: merge to all ${procs.length} sessions on it in ${s(allOn - merged)} s (live after ${s(live - merged)} s, last reload ${s(allOn - live)} s after the flip)`);
	} else if (!final) return false;
	else log(`${sha}: not all sessions on it by the watch's end: ${off.map(p => `${p.pid} on ${p.root ?? "(unknown)"}`).join(", ") || "(no sessions)"}`);
	return import("../plugins/core/phidb.ts").then(({ kvGet, kvSet }) => {
		kvSet(MERGE_TO_SESSIONS, [...kvGet(MERGE_TO_SESSIONS, [], phiHome), { sha, merged, live, allOn, n: procs.length }].slice(-20), phiHome);
		return true;
	});
}

/** mergeToSessions at each check until it records; a no-op without merge and live times. */
function mergeTracker(o) {
	let done = !(o.merged && o.live);
	return async (final = false) => { if (!done) done = await mergeToSessions({ ...o, final }); };
}

/** The registered sessions now, each with its pid when known: [{id, pid}]. Throws when the hub does not answer. The hub keeps a
 *  session for a while after its Pi is gone: `exited` when that Pi left its file, or (file cleaned up) its row is stale and no Pi has it. */
export async function sessionsSnapshot(hub = hubOf(), runDir = RUN, processes = {}) {
	const res = await fetch(`${hub.base}/api/sessions`, { headers: { authorization: `Bearer ${hub.token}` }, signal: AbortSignal.timeout(5_000) });
	if (!res.ok) throw Error(`hub /api/sessions HTTP ${res.status}`);
	const running = runFiles(runDir, processes), pids = new Map(running.map(f => [f.record?.sessionId, f.pid])), gone = crashed(runDir, running);
	const state = s => pids.has(s.id) ? { pid: pids.get(s.id) } : gone.has(s.id) || s.stale ? { exited: true } : {};
	return (await res.json()).map(s => ({ id: s.id, ...(s.name ? { name: s.name } : {}), ...(s.stale ? { stale: true } : {}), ...state(s) }));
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
export async function checkOnce({ hub = hubOf(), before = [], runDir, isAlive = alive, starts, missing = new Map(), recovered = new Set(), now = Date.now(), missingMs = MISSING_MS }) {
	let sessions;
	try { sessions = await sessionsSnapshot(hub, runDir, { alive: isAlive, starts }); } catch (e) { return `the phi hub does not answer (${e.message})`; }
	const page = await pageProblem(hub);
	if (page) return page;
	const reporting = reportStatus(sessions, recovered), left = s => s.exited || !isAlive(s.pid);
	for (const s of before) {
		if (reporting(s) || left(s)) missing.delete(s.id); // back, or exited on its own: not counted
		else if (!missing.has(s.id)) missing.set(s.id, now);
	}
	const lost = [...missing].filter(([, at]) => now - at >= missingMs).map(([id]) => id);
	// Full ids and names: 8 characters named the wrong session (ml and tool both start 01a273bd, started the same second).
	const label = id => { const s = before.find(b => b.id === id); return s?.name ? `${s.name} ${id}` : id; };
	if (lost.length) return `${lost.length} of ${before.length} sessions not back within ${Math.round(missingMs / 60_000)} min (${lost.map(label).join(", ")})`;
	return "";
}

/** Flip live back to `previous`, hold `release` (--follow waits for a newer commit), and note it. */
export async function rollBack({ phiHome, release, previous, why, restart = () => {} }) {
	const id = basename(release);
	// Lazy: release.mjs imports this file from inside its top-level await; a static import back is a cycle that never settles.
	const { rollBackTo } = await import("./release.mjs"), { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
	const refused = rollBackTo(phiHome, previous, { kvGet, kvSet });
	if (refused) { log(`FAIL ${id}: ${why}; not rolled back: ${refused}`); return false; }
	restart(release, previous);
	log(`ROLLED BACK: ${id} failed after going live (${why}); live -> ${basename(previous)}; ${id} is held until a newer commit`);
	noteRollback({ phiHome, release, to: previous, why }, kvSet);
	return true;
}

/** kv row a health check reads to alert the release's owner: {release, to, why, at}; "" once a later release held up. */
export const ROLLED_BACK = "release-rolled-back";
export function noteRollback({ phiHome, release, to, why }, kvSet) {
	kvSet(ROLLED_BACK, { release: basename(release), to: basename(to), why, at: Date.now() }, phiHome);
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
export async function watch({ phiHome, release, previous, before, hub, runDir, watchMs = WATCH_MS, everyMs = EVERY_MS, maxMs = MAX_WATCH_MS, missingMs = MISSING_MS, isAlive, starts, panes, restart, merged, live: liveAt, busy = () => "", sleep = ms => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
	const live = join(phiHome, "live"), start = now();
	let end = start + watchMs;
	log(`watching ${basename(release)} for ${Math.round(watchMs / 60_000)} min (${before.length} sessions before the flip)`);
	// brook 12-12: one slow answer rolled back a healthy release (the hub was busy with the relay deploy and the deploy
	// gate's browser run). A failure must hold for STRIKES checks in a row (~1 min) before it counts.
	let strikes = 0, last = now();
	const missing = new Map(), recovered = new Set();
	const track = mergeTracker({ phiHome, release, merged, live: liveAt, runDir, isAlive, starts, panes });
	while (now() < end) {
		await sleep(everyMs);
		if (target(live) !== release) { log(`${basename(release)} is no longer live; watch ends`); return "replaced"; }
		await track();
		const over = busy();
		if (over) { end = Math.min(start + maxMs, end + (now() - last)); last = now(); log(`not judging: ${over}`); continue; }
		last = now();
		const why = await judged(await checkOnce({ hub, before, runDir, isAlive, missing, recovered, missingMs, now: now() }), busy);
		if (!why) { strikes = 0; continue; }
		if (++strikes < STRIKES) { log(`check ${strikes} of ${STRIKES} failed: ${why}; checking again`); continue; }
		return await rollBack({ phiHome, release, previous, why, restart }) ? "rolled back" : "failed";
	}
	await track(true);
	const { kvGet, kvSet } = await import("../plugins/core/phidb.ts"), name = basename(release);
	kvSet(ROLLED_BACK, "", phiHome);
	// Rolled back once, put live again by hand, held up now: no longer bad or held.
	kvSet("release-bad", kvGet("release-bad", [], phiHome).filter(n => n !== name), phiHome);
	if (kvGet("release-held", "", phiHome) === name) kvSet("release-held", "", phiHome);
	log(`${basename(release)} held up for ${Math.round((now() - start) / 60_000)} min`);
	return "ok";
}

if (import.meta.main) {
	const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
	const phiHome = process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi");
	const { afterFlip } = await import("./release.mjs");
	const { overloaded, releaseKnobs } = await import("./release-gate.mjs");
	const { loadPerCpu } = await releaseKnobs().catch(() => ({ loadPerCpu: 2 }));
	const out = await watch({ phiHome, release: arg("--release"), previous: arg("--previous"), before: JSON.parse(arg("--before") ?? "[]"),
		merged: Number(arg("--merged")) || undefined, live: Number(arg("--live")) || undefined,
		busy: () => overloaded({ perCpu: loadPerCpu }), restart: process.env.PHI_RELEASE_HOME ? undefined : afterFlip });
	if (arg("--flip") && (out === "ok" || out === "failed")) {
		const { watchResult } = await import("./release-status.ts");
		watchResult(phiHome, basename(arg("--release")), out === "ok" ? "stable" : "failed", arg("--flip"));
	}
	process.exit(out === "ok" || out === "replaced" ? 0 : 1);
}
