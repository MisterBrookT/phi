// Phi's Rust binaries (phi-perf 12-20): apps/phi-term-host (the terminal host, 37 MB as Node -> ~2 MB) and apps/phi-hub
// (the hub supervisor, 104 MB as Node). Shipped as source in each release folder and built on first use, cached by source
// hash as ~/.phi/bin/<crate>-<hash> (like phi-cover in privacy-cover.ts): a release with the same code reuses the binary,
// a new one builds once. The cache sits under the real home even in tests (a build cache, like Playwright's browsers), so a test run does not rebuild per temp HOME; cargo
// finds its toolchain there too (RUSTUP_HOME, CARGO_HOME) under a test's temp HOME.
import { execFile } from "node:child_process";
import { quietly } from "../../core/stale.ts";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type Crate = "phi-term-host" | "phi-hub";
const CRATES: Crate[] = ["phi-term-host", "phi-hub"];
/** A crate shipped in a release (default: this file's release, …/apps/<crate>). */
export const crateDir = (crate: Crate, root = fileURLToPath(new URL("../../../", import.meta.url))) => join(root, "apps", crate);
const binDir = () => process.env.PHI_BIN_DIR || join(userInfo().homedir, ".phi", "bin");

const sources = (dir: string): string[] => readdirSync(dir).sort().flatMap(f => {
	const p = join(dir, f);
	return statSync(p).isDirectory() ? sources(p) : [p];
});
/** Hash of what builds a crate: Cargo.toml, Cargo.lock and src/. Names the cached binary. The terminal host's is the code
 *  a hub sends (x-phi-host-code), so a host from another release swaps itself out once no tab is open; the supervisor's
 *  is its --code, so a release with new supervisor code makes it exit and process-compose start the new one. apps/phi-hub/src/main.rs
 *  computes the same hash. */
export function crateHash(dir: string): string {
	const h = createHash("sha256");
	for (const f of ["Cargo.toml", "Cargo.lock", ...sources(join(dir, "src")).map(p => p.slice(dir.length + 1))]) { h.update(f); try { h.update(readFileSync(join(dir, f))); } catch {} }
	return h.digest("hex").slice(0, 16);
}

const building = new Map<string, Promise<string>>();
/** The binary for `crate`'s code in `root`, built if missing (cargo, release profile, a shared target dir per crate so a
 *  rebuild is incremental). Rejects with cargo's error when the crate does not build. */
export function crateBinary(crate: Crate, root?: string): Promise<string> {
	const dir = crateDir(crate, root);
	const out = join(binDir(), `${crate}-${crateHash(dir)}`);
	if (existsSync(out)) return Promise.resolve(out);
	const now = building.get(out);
	if (now) return now;
	const p = new Promise<string>((ok, bad) => {
		mkdirSync(binDir(), { recursive: true });
		const target = join(binDir(), `target-${crate}`);
		const cargo = process.env.CARGO || (existsSync(join(userInfo().homedir, ".cargo/bin/cargo")) ? join(userInfo().homedir, ".cargo/bin/cargo") : "cargo");
		execFile(cargo, ["build", "--release", "--locked", "--manifest-path", join(dir, "Cargo.toml")], { env: { RUSTUP_HOME: join(userInfo().homedir, ".rustup"), CARGO_HOME: join(userInfo().homedir, ".cargo"), ...process.env, CARGO_TARGET_DIR: target }, timeout: 600_000, maxBuffer: 16 << 20 }, quietly((e: Error | null, _o: string, err: string) => {
			if (e) return bad(Error(`${crate} did not build: ${String(err).slice(-2000)}`));
			// Copy then rename: another process building the same hash at once never runs a half-written file.
			const tmp = `${out}.${process.pid}.tmp`;
			try { copyFileSync(join(target, "release", crate), tmp); renameSync(tmp, out); ok(out); } catch (x) { bad(x); }
		}));
	}).finally(() => { building.delete(out); });
	building.set(out, p);
	return p;
}

/** Build (or reuse) every crate of the release at `root`: release.mjs and CI call this, so a crate that does not build
 *  fails the release, never the hub's start or a first terminal tab. */
export const buildAll = (root?: string) => Promise.all(CRATES.map(c => crateBinary(c, root)));

/** Drop cached binaries no kept release needs (`roots`: the release folders left after a prune) and every cargo target
 *  dir (~400 MB each; a rebuild is a release-time cost, not worth the disk). A running binary keeps its inode. */
export function pruneBinaries(roots: string[]): string[] {
	const want = new Set(roots.flatMap(r => CRATES.filter(c => existsSync(join(crateDir(c, r), "Cargo.toml"))).map(c => `${c}-${crateHash(crateDir(c, r))}`)));
	const gone: string[] = [];
	let names: string[] = [];
	try { names = readdirSync(binDir()); } catch {}
	for (const n of names) {
		const crate = CRATES.find(c => n.startsWith(`${c}-`) || n === `target-${c}`);
		if (!crate || want.has(n)) continue;
		rmSync(join(binDir(), n), { recursive: true, force: true }); gone.push(n);
	}
	return gone;
}
