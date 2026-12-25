#!/usr/bin/env node
// Release design step 1 (tools 2026-12-26): the PR builds the release's package and checks it; nobody installs it yet.
//   node scripts/release-package.mjs <out folder>   (pr.yml, job release-package)
// The package is phi-<tree>.tar.gz: the committed files and bin/ with the Rust binaries, named after the git tree, because a
// merge almost always has exactly the PR's tree. node_modules is not in it. The check runs on the unpacked package, not on
// the checkout: today's release check (release-check.mjs), then both binaries are started (package-binaries.mjs).
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const root = join(import.meta.dirname, "..");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** HEAD of `repoDir` and the binaries -> {tree, file, sha256, bytes}; the sum is also saved as <file>.sha256. */
export function pack({ repoDir, out, binaries }) {
	const tree = git(repoDir, "rev-parse", "HEAD^{tree}"), file = join(out, `phi-${tree}.tar.gz`), stage = mkdtempSync(join(tmpdir(), "phi-pack-"));
	try {
		mkdirSync(out, { recursive: true });
		const tar = join(stage, "code.tar"), dir = join(stage, "phi");
		mkdirSync(join(dir, "bin"), { recursive: true });
		execFileSync("git", ["archive", "-o", tar, "HEAD"], { cwd: repoDir });
		execFileSync("tar", ["-xf", tar, "-C", dir]);
		for (const b of binaries) cpSync(b, join(dir, "bin", basename(b)));
		execFileSync("tar", ["-czf", file, "-C", dir, "."]);
	} finally { rmSync(stage, { recursive: true, force: true }); }
	const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
	writeFileSync(`${file}.sha256`, `${sha256}  ${basename(file)}\n`);
	return { tree, file, sha256, bytes: statSync(file).size };
}

/** Unpack `file` into `dir` with a copy of the checkout's node_modules (same lockfile: it is the same commit). */
export function unpack({ file, dir, modules }) {
	mkdirSync(dir, { recursive: true });
	execFileSync("tar", ["-xzf", file, "-C", dir]);
	execFileSync("cp", [process.platform === "darwin" ? "-cR" : "-R", modules, join(dir, "node_modules")]);
}

if (import.meta.main) {
	const out = process.argv[2];
	if (!out || process.argv.length !== 3) { console.error("usage: node scripts/release-package.mjs <out folder>"); process.exit(2); }
	const { buildAll } = await import("../plugins/remote/hub/rust-bin.ts");
	const times = [], timed = async (name, fn) => { const t0 = Date.now(), v = await fn(); times.push(`${name} ${((Date.now() - t0) / 1000).toFixed(1)} s`); return v; };
	const work = mkdtempSync(join(tmpdir(), "phi-package-")), dir = join(work, "phi");
	let status = 1;
	try {
		const binaries = await timed("build binaries", () => buildAll(root));
		const p = await timed("pack", () => pack({ repoDir: root, out: resolve(out), binaries }));
		await timed("unpack", () => unpack({ file: p.file, dir, modules: join(root, "node_modules") }));
		// PHI_BIN_DIR: a binary missing from the package is not taken from this machine's cache.
		const run = script => spawnSync(process.execPath, [join(dir, "scripts", script)], { cwd: dir, stdio: "inherit", timeout: 120_000, env: { ...process.env, PHI_REMOTE_AUTOSTART: "", PHI_PACKAGES: "", PHI_BIN_DIR: join(dir, "bin") } }).status ?? 1;
		status = await timed("check", () => run("release-check.mjs")) || await timed("binaries run", () => run("package-binaries.mjs"));
		console.log(`[release-package] ${status ? "FAILED its check" : "ok"}: ${basename(p.file)}, ${(p.bytes / 1e6).toFixed(1)} MB, sha256 ${p.sha256}`);
	} finally { rmSync(work, { recursive: true, force: true }); }
	console.log(`[release-package] ${times.join(", ")}`);
	process.exit(status);
}
