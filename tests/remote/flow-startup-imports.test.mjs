// @area ui-phone @speed commit
// brook 12-19 (pi-startup): "cut Pi startup with phi's extensions from ~6.6 s to < 1.5 s. Lazy-load heavy plugins and
// imports; no behaviour regressions." Every Pi start loads the remote extension (plugins/remote/index.ts), so it must
// not load the hub server (hub/remote-hub.ts, which pulls the whole phone page and its packages): the hub runs in its
// own process (hub/hub-service.ts) and the extension only talks to it over HTTP.
import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

/** Every module URL that importing `entry` loads, and every file it reads ("read:<path>"), in a fresh node. */
function loadedBy(entry) {
	const script = `
		import { registerHooks, syncBuiltinESMExports } from "node:module";
		import fs from "node:fs";
		const seen = new Set(), read = fs.readFileSync;
		fs.readFileSync = function (p, ...a) { seen.add("read:" + String(p)); return read.call(this, p, ...a); };
		syncBuiltinESMExports();
		registerHooks({ resolve(s, c, next) { const r = next(s, c); seen.add(r.url); return r; } });
		await import(${JSON.stringify(join(root, entry))});
		writeFileSync(process.env.OUT, JSON.stringify([...seen]));
		process.exit(0);`;
	const dir = mkdtempSync(join(tmpdir(), "phi-imports-")), out = join(dir, "seen.json");
	try {
		execFileSync(process.execPath, ["--input-type=module", "-e", `import { writeFileSync } from "node:fs";${script}`], { cwd: root, stdio: "ignore", timeout: 60_000, env: { ...process.env, OUT: out } });
		return JSON.parse(readFileSync(out, "utf8"));
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

test("loading the remote extension leaves the hub server, the phone page and their packages unloaded", () => {
	const urls = loadedBy("plugins/remote/index.ts");
	const local = urls.filter(u => u.startsWith("file:") && !u.includes("/node_modules/")).map(u => u.slice(u.indexOf("/plugins/") + 1));
	assert.ok(local.includes("plugins/remote/index.ts"), "the probe saw the entry");
	const heavy = local.filter(f => f === "plugins/remote/hub/remote-hub.ts" || f.startsWith("plugins/remote/web/") && !f.startsWith("plugins/remote/web/assets/term-assets") || f === "plugins/remote/hub/page-pick.ts");
	assert.deepEqual(heavy, [], "the hub server and phone page load only in the hub process");
	// KaTeX and beautiful-mermaid (ELK, ~2 MB) load on the first phone render. (marked and lovely-mermaid come with Pi itself.)
	const pkgs = ["linkedom", "@mozilla/readability", "smol-toml", "katex", "beautiful-mermaid", "elkjs"].filter(p => urls.some(u => u.includes(`/node_modules/${p}/`)));
	assert.deepEqual(pkgs, [], "packages only the hub or a render uses stay unloaded");
	const reads = urls.filter(u => u.startsWith("read:") && /\/node_modules\/(@xterm|@zerodice0|@fontsource)\//.test(u));
	assert.deepEqual(reads, [], "the terminal's engines and font are read on first request, not at load");
});
