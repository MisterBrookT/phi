#!/usr/bin/env node
// Release design step 2 (tools 2026-12-26): after a release is live, the Mac downloads GitHub's package of the same git tree
// and compares it with its own build. Nothing is released from it. release.mjs --follow starts this detached and at low
// priority after the flip, and again on later ticks while it is not finished; it never delays, holds or fails a release.
//   node scripts/release-compare.mjs --release <dir> --tree <tree> --repo <owner/name>
// Rows: kv release-package (last 60 releases). Switch: config release.comparePackage.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { unpack } from "./release-package.mjs";

export const ROWS = "release-package", TRIES = 5, STARTS = 40, WAIT_MS = 20 * 60_000;
const RUN = "release-package-run", KNOWN = "release-package-binaries";
const WORKFLOWS = { ".github/workflows/pr.yml": ["pull_request", "pr"], ".github/workflows/package.yml": ["push", "main"] };
const sha256 = file => createHash("sha256").update(readFileSync(file)).digest("hex");

/** Whether this release's comparison should start now. `row` = its kv row, `run` = {pid, at, sha, n} of the last one started.
 *  At most STARTS per release: one that crashes before it can write its row must not come back every 15 s for good. */
export function due(row, run, { sha, now = Date.now(), alive = () => false } = {}) {
	if (row?.result || (run?.sha === sha && run?.n >= STARTS) || (run && now - run.at < 10 * 60_000 && alive(run.pid))) return false;
	return !row?.next || now >= row.next;
}

/** The newest artifact that is really ours: this repo's own branch, one of the two workflows, not expired. -> {id, digest, from} */
export function pick(artifacts, runOf, repo) {
	for (const a of [...artifacts].sort((x, y) => y.created_at.localeCompare(x.created_at))) {
		if (a.expired || !a.digest?.startsWith("sha256:") || a.workflow_run.head_repository_id !== a.workflow_run.repository_id) continue;
		const run = runOf(a.workflow_run.id), [event, from] = WORKFLOWS[run.path] ?? [];
		if (!event || run.event !== event || run.repository.full_name !== repo || run.head_repository?.full_name !== repo || (from === "main" && run.head_branch !== "main")) continue;
		return { id: a.id, digest: a.digest.slice(7), from };
	}
}

/** path -> "mode content" of every file and link below `dir`, without the top folders in `skip`. */
export function files(dir, skip = []) {
	const out = new Map(), walk = at => {
		for (const n of readdirSync(join(dir, at))) {
			const p = at ? `${at}/${n}` : n, full = join(dir, p), s = lstatSync(full);
			if (skip.includes(p)) continue;
			if (s.isDirectory()) walk(p);
			else out.set(p, s.isSymbolicLink() ? `link ${readlinkSync(full)}` : `${(s.mode & 0o777).toString(8)} ${sha256(full)}`);
		}
	};
	walk("");
	return out;
}

/** Files only the Mac's folder has, each with its reason. Anything else that differs is a real difference. */
const MAC_ONLY = {
	RELEASE: "written by the Mac's build: the commit's name",
	".release-ok": "written by the Mac after its checks passed",
	".release-built": "written by the Mac while a check waits for its retry",
	// The relay deploy runs in the live release's folder, beside this comparison (first real one, 101ac17967ce).
	"plugins/remote/transports/cloudflare/worker/.wrangler/installed-web.ts": "written by the relay deploy (scripts/deploy-relay.mjs)",
};
const macOnly = f => MAC_ONLY[f] ?? (/^\.shots\/[^/]+\.png$/.test(f) ? "screenshot of a deploy-set test, which the relay deploy runs in this folder" : undefined);
/** -> {explained: [{file, cause}], differences: [file: what]} of the code (node_modules is not in the package; bin/ is compared apart). */
export function compareCode(pkg, own) {
	const a = files(pkg, ["node_modules", "bin"]), b = files(own, ["node_modules"]), explained = [], differences = [];
	for (const f of [...new Set([...a.keys(), ...b.keys()])].sort()) {
		if (a.get(f) === b.get(f)) continue;
		if (!a.has(f) && macOnly(f)) explained.push({ file: f, cause: macOnly(f) });
		else differences.push(`${f}: ${!a.has(f) ? "only on the Mac" : !b.has(f) ? "only in the package" : "different content or mode"}`);
	}
	return { explained, differences };
}

/** Why two builds of the same source differ in bytes, read from the binaries themselves; "" = no reason found. */
export function binaryCause(a, b) {
	const of = (buf, re) => [...new Set(buf.toString("latin1").match(re) ?? [])].sort().join(" ");
	const why = [["Rust compiler", /\/rustc\/[0-9a-f]{12}/g], ["builder's home folder", /\/Users\/[a-z]+\/\.cargo/g]]
		.map(([what, re]) => [what, of(a, re), of(b, re)]).filter(([, x, y]) => x && y && x !== y);
	return why.map(([what, x, y]) => `${what}: ${x} here ${y}`).join("; ");
}

/** The two binaries: same names (a name holds its source's hash), and with other bytes a known cause and the same behaviour. */
export function compareBinaries({ pkg, binDir, names, known = [], behave }) {
	const explained = [], differences = [], mine = names, theirs = readdirSync(join(pkg, "bin")).sort();
	if (mine.join() !== theirs.join()) return { explained, differences: [`bin: the package has ${theirs.join(", ")}, the Mac ${mine.join(", ")}`], known };
	const pairs = mine.map(n => [n, sha256(join(pkg, "bin", n)), sha256(join(binDir, n))]).filter(([, x, y]) => x !== y);
	for (const [n] of pairs) {
		const cause = binaryCause(readFileSync(join(pkg, "bin", n)), readFileSync(join(binDir, n)));
		if (cause) explained.push({ file: `bin/${n}`, cause }); else differences.push(`bin/${n}: other bytes, no cause found`);
	}
	const key = pairs.map(p => p.join(" ")).join("\n");
	if (!pairs.length || known.includes(key)) return { explained, differences, known };
	const theirRun = behave(join(pkg, "bin")), myRun = behave(binDir);
	if (theirRun.ok && myRun.ok && theirRun.said === myRun.said) return { explained, differences, known: [...known, key].slice(-10) };
	differences.push(`bin: they do not behave the same: package ${theirRun.ok ? "ok" : theirRun.said}; Mac ${myRun.ok ? "ok" : myRun.said}`);
	return { explained, differences, known };
}

/** The row after one try. `got` = {missing} (no package of this tree yet), {error}, or the finished comparison. */
export function step(row, got, now = Date.now()) {
	if (got.missing) return now - row.at < WAIT_MS ? { ...row, next: now + 60_000 } : { ...row, next: 0, result: "no package" };
	if (!got.error) return { ...row, ...got, tries: row.tries + 1, next: 0, result: got.differences.length ? "different" : "same" };
	const tries = row.tries + 1, fails = [...row.fails, { at: now, why: got.error }];
	return { ...row, tries, fails, next: now, ...(tries >= TRIES ? { result: "gave up" } : {}) };
}

/** Called by release.mjs --follow for the live release: starts the comparison when it is due. Never throws. */
export async function startCompare({ sha, dir, repoDir, home, log }) {
	try {
		const script = join(dir, "scripts/release-compare.mjs");
		if (process.env.PHI_RELEASE_HOME || sha.includes("+") || !existsSync(script)) return;
		const { releaseKnobs } = await import("./release-gate.mjs");
		if (!(await releaseKnobs()).comparePackage) return;
		const { kvGet, kvSet } = await import("../plugins/core/phidb.ts");
		const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
		const run = kvGet(RUN, null, home);
		if (!due(kvGet(ROWS, [], home).find(r => r.sha === sha), run, { sha, alive })) return;
		const git = (...a) => execFileSync("git", ["-C", repoDir, ...a], { encoding: "utf8", timeout: 10_000 }).trim();
		const repo = /github\.com[:/](.+?)(?:\.git)?$/.exec(git("remote", "get-url", "origin"))?.[1];
		if (!repo) return;
		mkdirSync(join(home, "logs"), { recursive: true });
		const out = openSync(join(home, "logs/release.log"), "a");
		const child = spawn("nice", ["-n", "15", process.execPath, script, "--release", dir, "--tree", git("rev-parse", `${sha}^{tree}`), "--repo", repo], { detached: true, stdio: ["ignore", out, out] });
		child.on("error", () => {}); child.unref(); closeSync(out);
		if (child.pid) kvSet(RUN, { pid: child.pid, at: Date.now(), sha, n: run?.sha === sha ? run.n + 1 : 1 }, home);
	} catch (e) { log(`package comparison did not start: ${e.message}`); }
}

const gh = (path, opts = {}) => execFileSync("gh", ["api", path], { encoding: "utf8", timeout: 120_000, stdio: ["ignore", "pipe", "pipe"], ...opts });
/** Download, check and compare once. -> what step() takes. */
export function compareOnce({ dir, tree, repo, work, binDir, names, known, behave }) {
	const found = pick(JSON.parse(gh(`repos/${repo}/actions/artifacts?name=phi-${tree}&per_page=20`)).artifacts, id => JSON.parse(gh(`repos/${repo}/actions/runs/${id}`)), repo);
	if (!found) return { missing: true };
	rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
	const zip = join(work, "package.zip"), pkg = join(work, "phi"), file = join(work, `phi-${tree}.tar.gz`), t0 = Date.now(), fd = openSync(zip, "w");
	try { gh(`repos/${repo}/actions/artifacts/${found.id}/zip`, { stdio: ["ignore", fd, "pipe"] }); } finally { closeSync(fd); }
	const seconds = Math.round((Date.now() - t0) / 100) / 10;
	if (sha256(zip) !== found.digest) throw Error("the download's sha256 is not the one GitHub names");
	execFileSync("unzip", ["-q", zip, "-d", work]);
	if (!existsSync(file)) throw Error(`the package holds no phi-${tree}.tar.gz`);
	if (readFileSync(`${file}.sha256`, "utf8").split(" ")[0] !== sha256(file)) throw Error("the package's sha256 does not match");
	unpack({ file, dir: pkg, modules: join(dir, "node_modules") });
	const code = compareCode(pkg, dir);
	// Its binaries run only when the code around them is the code the Mac built itself.
	const bin = code.differences.length ? { explained: [], differences: [], known } : compareBinaries({ pkg, binDir, names, known, behave: bins => behave(pkg, bins) });
	return { from: found.from, seconds, explained: [...code.explained, ...bin.explained], differences: [...code.differences, ...bin.differences], known: bin.known };
}

/** What a set of binaries does (package-binaries.mjs): the hub starts and answers, a terminal opens and echoes. */
function behave(pkg, bins, names) {
	const root = join(pkg, "bin-run"); rmSync(root, { recursive: true, force: true }); mkdirSync(root);
	for (const n of names) cpSync(join(bins, n), join(root, n));
	const r = spawnSync(process.execPath, [join(pkg, "scripts/package-binaries.mjs"), root], { cwd: pkg, encoding: "utf8", timeout: 120_000 });
	return { ok: r.status === 0, said: `${r.stdout}${r.stderr}`.trim() || String(r.error?.message ?? `exit ${r.status}`) };
}

if (import.meta.main) {
	const arg = n => process.argv[process.argv.indexOf(n) + 1], dir = arg("--release"), tree = arg("--tree"), repo = arg("--repo"), sha = basename(dir);
	const { kvGet, kvSet } = await import("../plugins/core/phidb.ts"), { crateDir, crateHash } = await import("../plugins/remote/hub/rust-bin.ts");
	const home = process.env.PHI_HOME ?? join(homedir(), ".phi"), work = join(home, "release-package"), binDir = process.env.PHI_BIN_DIR || join(homedir(), ".phi/bin");
	const names = ["phi-hub", "phi-term-host"].map(c => `${c}-${crateHash(crateDir(c, dir))}`).sort();
	const row = kvGet(ROWS, [], home).find(r => r.sha === sha) ?? { sha, tree, at: Date.now(), tries: 0, fails: [] };
	let got;
	try { got = compareOnce({ dir, tree, repo, work, binDir, names, known: kvGet(KNOWN, [], home), behave: (pkg, bins) => behave(pkg, bins, names) }); }
	catch (e) { got = { error: String(e.stderr || e.message || e).trim().split("\n").pop().slice(0, 300) }; }
	const { known, ...result } = got, next = step(row, result);
	if (known) kvSet(KNOWN, known, home);
	kvSet(ROWS, [...kvGet(ROWS, [], home).filter(r => r.sha !== sha), next].slice(-60), home);
	// The last package stays only to look into a difference.
	if (next.result === "different") for (const f of ["package.zip", "phi/node_modules"]) rmSync(join(work, f), { recursive: true, force: true });
	else rmSync(work, { recursive: true, force: true });
	const say = m => console.log(`[release-package] ${sha}: ${m}`);
	if (next.result === "same" || next.result === "different") say(`${next.result} as GitHub's package (${next.from === "pr" ? "tree found" : "built on main"}, download ${next.seconds} s, try ${next.tries})${next.differences.length ? `: ${next.differences.slice(0, 5).join("; ")}` : ""}`);
	else if (next.result) say(`${next.result} after ${next.tries} tries${next.fails.length ? `: ${next.fails.at(-1).why}` : ""}`);
	else if (got.error) say(`download failed (try ${next.tries} of ${TRIES}): ${got.error}`);
}
