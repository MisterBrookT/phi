// Preloaded (`node --import`) into the one process a bench part measures, never into brook's: it answers on the unix socket
// PHI_BENCH_SOCK with that process's own counters. CPU and heap come from inside, so ps rounding and swapping do not matter.
import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import childProcess, { execFileSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc"), path = process.env.PHI_BENCH_SOCK;
delete process.env.PHI_BENCH_SOCK; // a child of the measured process is not measured

const footprint = execFileSync; // the original, uncounted
// How many processes it starts: a count, the same on every machine, and their cost is not in this process's own CPU time.
let spawns = 0;
if (path) {
	for (const k of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync"]) { const f = childProcess[k]; childProcess[k] = Object.assign(function (...a) { spawns++; return f.apply(this, a); }, f); }
	syncBuiltinESMExports();
}

/** Memory only this process holds, in MB: what `footprint` (macOS) or smaps (Linux) says; RSS counts shared pages and misses swapped ones. */
function ownMb() {
	if (process.platform === "linux") return Number(/Private_Dirty:\s+(\d+)/.exec(readFileSync("/proc/self/smaps_rollup", "utf8"))?.[1]) / 1024;
	const m = /phys_footprint: ([\d.]+) (KB|MB|GB)/.exec(footprint("footprint", ["-p", String(process.pid)], { encoding: "utf8" }));
	return Number(m[1]) * { KB: 1 / 1024, MB: 1, GB: 1024 }[m[2]];
}
function counters(collect) {
	const c = process.cpuUsage(); // before the collection below, which is the bench's own work
	const r = { pid: process.pid, cpuMs: (c.user + c.system) / 1000, spawns, peakMb: process.resourceUsage().maxRSS / 1024, starts: globalThis.__phiBenchStarts ?? 0 };
	if (!collect) return r;
	gc(); gc();
	const m = process.memoryUsage();
	return { ...r, heapMb: (m.heapUsed + m.external) / 1048576, ownMb: ownMb() };
}
let tmpS; async function tmpProfile(w){const {Session}=await import('node:inspector/promises');if(w==='profile-start'){tmpS=new Session();tmpS.connect();await tmpS.post('Profiler.enable');await tmpS.post('Profiler.start');return {}}const {profile}=await tmpS.post('Profiler.stop');tmpS.disconnect();return profile}
if (path) {
	rmSync(path, { force: true });
	const server = createServer(s => s.on("error", () => {}).once("data", async d => s.end(JSON.stringify(/^profile/.test(String(d)) ? await tmpProfile(String(d)) : counters(String(d) === "gc")))));
	server.listen(path); server.unref();
}
