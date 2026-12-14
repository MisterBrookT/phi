// brook 2026-12-02 (test cost redesign, approved): "a test should be cheap; a test that truly needs many cores for long
// belongs in CI, not on the Mac." Each test file runs alone and is measured: wall, CPU seconds (it and its children),
// peak RSS of its process tree, and processes (1 + every node it starts; `spawned` counts every program). A fixed rule
// assigns the tier; `// @speed <t>` in the file's head must agree (1.5x noise band, both ways):
//   commit   wall < 2 s, 1 process, peak RSS < 500 MB          (pre-commit hook)
//   pr       over the commit budget, up to 60 s                 (PR gate, CI)
//   nightly  over 60 s, or `@real` (real programs or network)   (nightly full run)
//   node scripts/test-cost.mjs [--check] [--out F.jsonl] [--jobs N] [--tier t] [files...]
// Rows go to --out (the CI artifact) and are appended to ~/.phi/testcost.jsonl.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { TEST_FLAGS } from "./test-run.mjs";

export const COMMIT = { wall_s: 2, procs: 1, peak_rss_mb: 500 }, NIGHTLY_WALL_S = 60, BAND = 1.5;
export const GROUPS = ["commit", "pr", "nightly"];
export const LOG = process.env.PHI_TESTCOST_LOG ?? join(homedir(), ".phi/testcost.jsonl");
const COUNTER = join(import.meta.dirname, "test-cost-count.mjs");

export const groupOf = c => c.wall_s > NIGHTLY_WALL_S ? "nightly"
	: c.wall_s >= COMMIT.wall_s || c.procs > COMMIT.procs || c.peak_rss_mb >= COMMIT.peak_rss_mb ? "pr" : "commit";
const fits = (c, g, band) => g === "nightly" || (c.wall_s <= NIGHTLY_WALL_S * band
	&& (g === "pr" || (c.wall_s < COMMIT.wall_s * band && c.procs <= COMMIT.procs && c.peak_rss_mb < COMMIT.peak_rss_mb * band)));

/** rows carry {group (the tag), realWorld}; -> one message per file whose tag disagrees with its cost. */
export function checkRows(rows) {
	const bad = [];
	for (const r of rows) {
		const got = groupOf(r), cost = `${r.wall_s.toFixed(1)} s, ${r.procs} procs, ${Math.round(r.peak_rss_mb)} MB`;
		if (!fits(r, r.group, BAND)) bad.push(`${r.file}: tagged ${r.group}, measured ${got} (${cost}); make it cheaper or tag it @speed ${got}`);
		else if (r.group === "pr" && fits(r, "commit", 1 / BAND)) bad.push(`${r.file}: tagged pr, measured commit (${cost}); tag it @speed commit`);
		else if (r.group === "nightly" && !r.realWorld && r.wall_s < NIGHTLY_WALL_S / BAND) bad.push(`${r.file}: tagged nightly, measured ${got} (${cost}); nightly is > 60 s or @real`);
	}
	return bad;
}

function treeRssKb(pid) {
	let out; try { out = execFileSync("ps", ["-A", "-o", "pid=,ppid=,rss="], { encoding: "utf8" }); } catch { return 0; }
	const kids = new Map(), rss = new Map();
	for (const l of out.split("\n")) { const [p, pp, r] = l.trim().split(/\s+/).map(Number); if (!p) continue; rss.set(p, r); (kids.get(pp) ?? kids.set(pp, []).get(pp)).push(p); }
	let sum = 0; const q = [pid];
	while (q.length) { const p = q.pop(); sum += rss.get(p) ?? 0; q.push(...(kids.get(p) ?? [])); }
	return sum;
}

/** `/usr/bin/time` output -> {cpu_s, maxrss_mb} (macOS -l: bytes; GNU -v: KB). */
export function parseTime(text) {
	const n = re => +(re.exec(text)?.[1] ?? 0);
	if (/Maximum resident set size \(kbytes\)/.test(text)) return { cpu_s: n(/User time \(seconds\): ([\d.]+)/) + n(/System time \(seconds\): ([\d.]+)/), maxrss_mb: n(/Maximum resident set size \(kbytes\): (\d+)/) / 1024 };
	return { cpu_s: n(/([\d.]+) user/) + n(/([\d.]+) sys/), maxrss_mb: n(/(\d+)\s+maximum resident set size/) / 2 ** 20 };
}

/** Run one test file alone -> {file, ok, timedOut, wall_s, cpu_s, peak_rss_mb, procs, spawned, out}. `args` go before
 * `--test` (the hermetic preload). */
export function measure(file, { cwd = process.cwd(), timeoutMs = 900_000, args = [], env = process.env } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "phi-tc-")), timeFile = join(dir, "time");
	const timeArgs = process.platform === "darwin" ? ["-l"] : ["-v"];
	const node = [process.execPath, ...args, ...TEST_FLAGS, "--test", "--test-reporter=dot", file]; // the same command test-run.mjs runs
	const nodeOptions = [env.NODE_OPTIONS, `--import=${COUNTER}`].filter(Boolean).join(" ");
	return new Promise(done => {
		const t0 = performance.now();
		const p = spawn("/usr/bin/time", [...timeArgs, "-o", timeFile, ...node], { cwd, env: { ...Object.fromEntries(Object.entries(env).filter(([k]) => k !== "NODE_TEST_CONTEXT" && !k.startsWith("PI_SUBAGENT"))), PHI_TESTCOST_DIR: dir, NODE_OPTIONS: nodeOptions }, stdio: ["ignore", "pipe", "pipe"], detached: true });
		let out = "", timedOut = false, peak = 0;
		p.stdout.on("data", d => out += d); p.stderr.on("data", d => out += d);
		const sample = setInterval(() => { peak = Math.max(peak, treeRssKb(p.pid)); }, 100);
		const t = setTimeout(() => { timedOut = true; try { process.kill(-p.pid, "SIGKILL"); } catch {} }, timeoutMs);
		p.on("close", code => {
			clearTimeout(t); clearInterval(sample);
			const wall_s = (performance.now() - t0) / 1000;
			let tm = { cpu_s: 0, maxrss_mb: 0 }; try { tm = parseTime(readFileSync(timeFile, "utf8")); } catch {}
			// n-* lines = every program any node in the tree started ("node" = a full runtime: cores and ~50+ MB). The
			// `node --test` runner starts the file through node internals, which the preload does not see: not counted.
			const lines = readdirSync(dir).filter(f => f.startsWith("n-")).flatMap(f => readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean));
			rmSync(dir, { recursive: true, force: true });
			done({ file, ok: code === 0 && !timedOut, timedOut, wall_s: +wall_s.toFixed(2), cpu_s: +tm.cpu_s.toFixed(2),
				peak_rss_mb: Math.round(Math.max(peak / 1024, tm.maxrss_mb)), procs: 1 + lines.filter(l => l === "node").length, spawned: lines.length, out });
		});
	});
}

export function appendRows(rows, file = LOG) {
	try { mkdirSync(dirname(file), { recursive: true }); appendFileSync(file, rows.map(r => JSON.stringify({ at: new Date().toISOString(), ...r }) + "\n").join("")); } catch {}
}
export const costRow = (r, tags) => ({ file: r.file, ok: r.ok, wall_s: r.wall_s, cpu_s: r.cpu_s, peak_rss_mb: r.peak_rss_mb, procs: r.procs, spawned: r.spawned, group: tags?.speed, realWorld: !!tags?.realWorld });

if (import.meta.url === `file://${process.argv[1]}`) {
	const { allTests, tagsOf, hermeticArgs, jobsFor } = await import("./test-run.mjs");
	const argv = process.argv.slice(2), opt = k => { const i = argv.indexOf(k); return i < 0 ? undefined : argv.splice(i, 2)[1]; };
	const out = opt("--out"), jobs = +(opt("--jobs") ?? jobsFor("phi-test")), group = opt("--tier");
	const doCheck = argv.includes("--check"), files = argv.filter(a => !a.startsWith("--"));
	const root = join(import.meta.dirname, "..");
	const list = files.length ? files : allTests().filter(f => !group || GROUPS.indexOf(tagsOf(f)?.speed) <= GROUPS.indexOf(group));
	const rows = [], q = [...list];
	await Promise.all(Array.from({ length: Math.min(jobs, q.length) }, async () => {
		while (q.length) {
			const f = q.shift(), r = await measure(f, { cwd: root, args: hermeticArgs(join(root, f)) });
			const row = costRow(r, tagsOf(f)); rows.push(row);
			console.log(`${r.ok ? "ok  " : "FAIL"} ${String(r.wall_s.toFixed(1)).padStart(6)} s ${String(r.cpu_s.toFixed(1)).padStart(6)} cpu ${String(r.peak_rss_mb).padStart(5)} MB ${String(r.procs).padStart(3)} p  ${f}`);
		}
	}));
	appendRows(rows); if (out) writeFileSync(out, rows.map(r => JSON.stringify(r)).join("\n") + "\n");
	const bad = doCheck ? checkRows(rows) : [];
	for (const b of bad) console.log(`GROUP DRIFT ${b}`);
	const failed = rows.filter(r => !r.ok).length, sum = k => rows.reduce((a, r) => a + r[k], 0);
	console.log(`${failed || bad.length ? "FAIL" : "ok"}: ${rows.length} files, ${sum("wall_s").toFixed(1)} s wall (summed), ${sum("cpu_s").toFixed(1)} s CPU, max ${Math.max(0, ...rows.map(r => r.peak_rss_mb))} MB; ${failed} failed, ${bad.length} drifted`);
	process.exit(failed || bad.length ? 1 : 0);
}
