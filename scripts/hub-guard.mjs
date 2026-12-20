#!/usr/bin/env node
// tools 12-20 (phase 2 of ~/.phi/workers/rust-hub.md doubles as the supervisor restart): the hub supervisor is what keeps
// the hub up, and brook may be asleep when it swaps. A guard started detached before a swap: if the hub does not answer
// /api/ping for `--within` (default 60 s) in a row during `--for` (default 15 min), it rolls back by itself: live flips to
// --previous (release.mjs --rollback's flip, release held), svkit gets a fresh try at phi-hub (touching services.toml
// clears a give-up), and the old supervisor is killed so svkit starts the previous release's. One 4u item says so.
//   node scripts/hub-guard.mjs --previous <release dir> [--within 60] [--for 900] [--port 8787] [--home ~/.phi]
//        [--services ~/workspace/tools/mackit/svkit/services.toml]
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const log = m => console.log(`${new Date().toISOString()} [hub-guard] ${m}`);

/** True when the hub answers /api/ping within 3 s. */
export async function answers(port) {
	try { return (await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(3_000) })).ok; } catch { return false; }
}

/** Watch; -> "ok" (held up for `forMs`) or "rolled back". Deps are injectable for the test. */
export async function guard({ port, previous, phiHome, services, withinMs = 60_000, forMs = 15 * 60_000, everyMs = 2_000, ping = answers, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)), rollBack }) {
	const end = now() + forMs;
	let downSince = 0;
	log(`watching the hub on ${port} for ${Math.round(forMs / 1000)} s; rollback to ${basename(previous)} after ${Math.round(withinMs / 1000)} s without an answer`);
	while (now() < end) {
		if (await ping(port)) { if (downSince) log(`hub answers again after ${Math.round((now() - downSince) / 1000)} s`); downSince = 0; }
		else if (!downSince) { downSince = now(); log("hub does not answer /api/ping"); }
		else if (now() - downSince >= withinMs) { await rollBack({ previous, phiHome, services, why: `no /api/ping answer for ${Math.round((now() - downSince) / 1000)} s` }); return "rolled back"; }
		await sleep(everyMs);
	}
	log("hub held up");
	return "ok";
}

/** svkit: an edit of services.toml clears a give-up (svkit.py reload); then the supervisor in charge is killed and svkit
 *  starts the one in the release live now points at. Only a hub supervisor (Node hub-service.ts or phi-hub-<hash>): a
 *  recorded pid may since belong to anything else. */
function freshTry({ services, kill, isHub }) {
	if (services && existsSync(services)) { const t = new Date(); utimesSync(services, t, t); }
	const pidFile = process.env.PHI_HUB_PIDFILE || join(homedir(), ".pi/agent/phi-remote/hub-supervisor.pid");
	try { const pid = Number(readFileSync(pidFile, "utf8").trim()); if (pid > 0 && isHub(pid)) kill(pid); } catch {}
}

const commandOf = pid => { try { return execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }); } catch { return ""; } };
export const isHubCommand = cmd => /hub-service\.ts/.test(cmd) || /(^|\/)phi-hub-[0-9a-f]+(\s|$)/.test(cmd.trim().split(/\s+/)[0] ?? "");

/** Live back to `previous`, a fresh svkit try, the stuck supervisor gone. */
export async function rollBackHub({ previous, phiHome, services, why, kill = pid => { try { process.kill(pid, "SIGKILL"); } catch {} }, isHub = pid => isHubCommand(commandOf(pid)), add4u = true }) {
	const { flip } = await import("./release.mjs");
	const live = join(phiHome, "live"), cur = (() => { try { return execFileSync("readlink", [live], { encoding: "utf8" }).trim(); } catch { return ""; } })();
	flip(live, previous);
	if (cur) flip(join(phiHome, "live.previous"), cur);
	const { kvSet } = await import("../plugins/core/phidb.ts");
	if (cur) kvSet("release-held", basename(cur), phiHome);
	freshTry({ services, kill, isHub });
	log(`ROLLED BACK: ${why}; live -> ${basename(previous)}${cur ? `, ${basename(cur)} held` : ""}`);
	if (add4u) try { const { addFourU } = await import("./release-watch.mjs"); addFourU({ phiHome, key: `hub-guard-${basename(cur || "x")}`, text: `Phi hub did not answer after the supervisor swap (${why}); rolled back to ${basename(previous)}` }); } catch (e) { log(`4u item not added: ${e.message}`); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
	const phiHome = arg("--home", process.env.PHI_RELEASE_HOME ?? join(homedir(), ".phi"));
	const previous = arg("--previous");
	if (!previous || !existsSync(join(previous, "plugins"))) { log("--previous <release dir> is needed"); process.exit(2); }
	const out = await guard({ port: Number(arg("--port", "8787")), previous, phiHome, services: arg("--services", join(homedir(), "workspace/tools/mackit/svkit/services.toml")),
		withinMs: Number(arg("--within", "60")) * 1000, forMs: Number(arg("--for", "900")) * 1000, rollBack: rollBackHub });
	process.exit(out === "ok" ? 0 : 1);
}
