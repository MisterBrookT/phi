// Preloaded (`node --import`) by scripts/test-cost.mjs: every program this process starts is noted, one line in
// $PHI_TESTCOST_DIR/n-<pid> ("node" or "other"). NODE_OPTIONS carries the preload to every node child, so programs
// started anywhere in the tree are counted.
import cp from "node:child_process";
import { appendFileSync } from "node:fs";
import { basename, join } from "node:path";
import { syncBuiltinESMExports } from "node:module";

const dir = process.env.PHI_TESTCOST_DIR;
if (dir) {
	const note = file => { try { appendFileSync(join(dir, `n-${process.pid}`), (file === process.execPath || /^node(js)?$/.test(basename(String(file))) ? "node" : "other") + "\n"); } catch {} };
	const proto = cp.ChildProcess.prototype, spawn = proto.spawn;
	proto.spawn = function (o) { note(o?.file); return spawn.call(this, o); }; // spawn, exec, execFile, fork
	for (const k of ["spawnSync", "execFileSync"]) { const f = cp[k]; cp[k] = function (file, ...a) { note(file); return f.call(this, file, ...a); }; }
	const ex = cp.execSync; cp.execSync = function (cmd, ...a) { note(/^\s*(\S*\/)?node\s/.test(String(cmd)) ? "node" : "sh"); return ex.call(this, cmd, ...a); };
	syncBuiltinESMExports();
}
