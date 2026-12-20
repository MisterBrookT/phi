// The terminal host binary (apps/phi-term-host, Rust; phi-perf 12-20: 37 MB as Node, ~1 MB as Rust). Shipped as source in
// each release folder and built on first use, cached by source hash as ~/.phi/bin/phi-term-host-<hash> (like phi-cover in
// privacy-cover.ts): a release with the same host code reuses the binary, a new one builds once. The cache sits under the
// real home even in tests (a build cache, like Playwright's browsers), so a test run does not rebuild per temp HOME; cargo
// finds its toolchain there too (RUSTUP_HOME, CARGO_HOME) under a test's temp HOME.
import { execFile } from "node:child_process";
import { quietly } from "../../core/stale.ts";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The crate shipped next to this file's release (…/apps/phi-term-host). */
const crateDir = (root = fileURLToPath(new URL("../../../", import.meta.url))) => join(root, "apps", "phi-term-host");
const binDir = () => process.env.PHI_BIN_DIR || join(userInfo().homedir, ".phi", "bin");

const sources = (dir: string): string[] => readdirSync(dir).sort().flatMap(f => {
	const p = join(dir, f);
	return statSync(p).isDirectory() ? sources(p) : [p];
});
/** Hash of what builds the host: Cargo.toml, Cargo.lock and src/. Names the cached binary and is the code a hub sends
 *  (x-phi-host-code), so a host from another release swaps itself out once no tab is open. */
export function termCodeHash(dir = crateDir()): string {
	const h = createHash("sha256");
	for (const f of ["Cargo.toml", "Cargo.lock", ...sources(join(dir, "src")).map(p => p.slice(dir.length + 1))]) { h.update(f); try { h.update(readFileSync(join(dir, f))); } catch {} }
	return h.digest("hex").slice(0, 16);
}

let building: Promise<string> | undefined;
/** The host binary for `dir`'s code, built if missing (cargo, release profile, a shared target dir so a rebuild is
 *  incremental). Rejects with cargo's error when the crate does not build. */
export function termHostBinary(dir = crateDir()): Promise<string> {
	const out = join(binDir(), `phi-term-host-${termCodeHash(dir)}`);
	if (existsSync(out)) return Promise.resolve(out);
	return building ??= new Promise<string>((ok, bad) => {
		mkdirSync(binDir(), { recursive: true });
		const target = join(binDir(), "target-phi-term-host");
		const cargo = process.env.CARGO || (existsSync(join(userInfo().homedir, ".cargo/bin/cargo")) ? join(userInfo().homedir, ".cargo/bin/cargo") : "cargo");
		execFile(cargo, ["build", "--release", "--locked", "--manifest-path", join(dir, "Cargo.toml")], { env: { RUSTUP_HOME: join(userInfo().homedir, ".rustup"), CARGO_HOME: join(userInfo().homedir, ".cargo"), ...process.env, CARGO_TARGET_DIR: target }, timeout: 600_000, maxBuffer: 16 << 20 }, quietly((e: Error | null, _o: string, err: string) => {
			if (e) return bad(Error(`phi-term-host did not build: ${String(err).slice(-2000)}`));
			// Copy then rename: another process building the same hash at once never runs a half-written file.
			const tmp = `${out}.${process.pid}.tmp`;
			try { copyFileSync(join(target, "release", "phi-term-host"), tmp); renameSync(tmp, out); ok(out); } catch (x) { bad(x); }
		}));
	}).finally(() => { building = undefined; });
}
