import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { kvGet, kvSet } from "../../plugins/core/phidb.ts";
import { LATE } from "../../scripts/release-check.mjs";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

/** Two real git repos and the real release.mjs in a scratch home; only the checks inside the candidate are stand-ins.
 * `release` is added to the release part of the scratch config. */
export function releaseRig(t, release = {}) {
	const d = realpathSync(mkdtempSync(join(tmpdir(), "phi-pair-"))), base = join(d, "base"), pkg = join(d, "pkg"), home = join(d, "phi");
	t.after(() => rmSync(d, { recursive: true, force: true }));
	const git = (cwd, ...a) => execFileSync("git", ["-C", cwd, "-c", "user.email=t@example.test", "-c", "user.name=t", "-c", "core.hooksPath=/dev/null", ...a], { encoding: "utf8" }).trim();
	const commit = (cwd, files) => { for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), text); } git(cwd, "add", "-A"); git(cwd, "commit", "-qm", "c"); return git(cwd, "rev-parse", "HEAD"); };
	for (const p of [base, pkg, home]) mkdirSync(p);
	for (const p of [base, pkg]) git(p, "init", "-q", "-b", "main");
	for (const p of ["scripts", "plugins/core"]) cpSync(join(root, p), join(base, p), { recursive: true });
	cpSync(join(root, "plugins/remote/hub/rust-bin.ts"), join(base, "plugins/remote/hub/rust-bin.ts"));
	const lock = JSON.stringify({ lockfileVersion: 3, packages: {} });
	rmSync(join(base, "scripts/upgrade-check.mjs")); rmSync(join(base, "scripts/jiti-warm.mjs"));
	commit(base, {
		"package.json": JSON.stringify({ name: "base", type: "module" }), "package-lock.json": lock, ".gitignore": "node_modules\n",
		"plugins/remote/transports/index.ts": `export const enabledDeploys = () => [{ name: "relay", inputs: /./, script: "scripts/deploy-mark.mjs", kv: "relay" }];`,
		"scripts/deploy-mark.mjs": `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(join(d, "deployed"))}, "");`,
		"scripts/rust-build.mjs": "", "scripts/release-check.mjs": `import { readFileSync } from "node:fs"; export const LATE = ${LATE};
if (process.argv[1].endsWith("release-check.mjs")) { const v = readFileSync(${JSON.stringify(join(d, "verdict"))}, "utf8"); if (v !== "0") console.error("[release-check] FAIL: " + (v === "${LATE}" ? "over 60 s" : "step x: broken")); process.exit(Number(v)); }`,
	});
	mkdirSync(join(base, "node_modules")); writeFileSync(join(base, "node_modules/.package-lock.json"), lock);
	for (const n of ["jiti", "@earendil-works"]) if (existsSync(join(root, "node_modules", n))) symlinkSync(join(root, "node_modules", n), join(base, "node_modules", n));
	commit(pkg, { "package.json": JSON.stringify({ name: "pkg" }) });
	const bin = join(d, "bin"); mkdirSync(bin); writeFileSync(join(bin, "phi-hub-0000000000000000"), "");
	const config = join(d, "home/.phi"); mkdirSync(config, { recursive: true });
	for (const h of [config, home]) writeFileSync(join(h, "config.json"), JSON.stringify({ release: { ...release, loadPerCpu: 20, packages: [{ name: "personal", repo: pkg }] } }));
	const env = { ...process.env, HOME: join(d, "home"), PHI_HOME: home, PI_CODING_AGENT_DIR: join(d, "agent"), PHI_RELEASE_HOME: home, PHI_BIN_DIR: bin, PHI_RELEASE_REPO: base, PHI_RELEASE_NO_GATE: "" };
	const run = verdict => {
		writeFileSync(join(d, "verdict"), String(verdict));
		const r = spawnSync(process.execPath, [join(base, "scripts/release.mjs"), "--follow"], { encoding: "utf8", env: { ...env, PHI_RELEASE_HEAD: git(base, "rev-parse", "HEAD") } });
		return { code: r.status, out: r.stdout + r.stderr };
	};
	const id = () => `${git(base, "rev-parse", "--short=12", "HEAD")}+personal-${git(pkg, "rev-parse", "HEAD").slice(0, 8)}`;
	const live = () => { try { return basename(readlinkSync(join(home, "live"))); } catch { return ""; } };
	const status = () => { const x = spawnSync(process.execPath, [join(base, "scripts/release.mjs"), "--status"], { encoding: "utf8", env }); return x.stdout + x.stderr; };
	/** The retry's wait is over, on a quiet machine. */
	const due = () => { const row = kvGet("release-check-late", null, home); kvSet("release-check-late", { ...row, next: 0 }, home); };
	return { base, pkg, home, bin, env, commit, run, id, live, due, status };
}
