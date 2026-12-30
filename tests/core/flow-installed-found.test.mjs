// @area tools @speed commit
// brook 2026-12-10 (repo split, final step): "installed-config.ts and installed-web.ts: the base discovers installed plugins
// from pi's loaded packages or settings, not a hard-coded import list, so the base repo has no reference to personal plugins."
// Rule: config parts, web pieces and hub parts come from the plugin folders of the base and every local package in Pi's
// settings.json `packages`; a symlinked folder and another copy of the base are skipped; the relay gets the same list
// as static imports.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { tempDir } from "../helpers/temp-dir.mjs";
import { join } from "node:path";
import { baseRoot, hiddenPackages, installed, packageRoots, pluginFiles, settingsPackages } from "../../plugins/core/installed.ts";
import { installedWebModule } from "../../scripts/deploy-relay.mjs";

const tmp = tempDir("phi-installed-");
const pkg = (dir, name, plugins) => {
	mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, "package.json"), JSON.stringify({ name }));
	for (const [p, files] of Object.entries(plugins)) { mkdirSync(join(dir, "plugins", p), { recursive: true }); for (const [f, src] of Object.entries(files)) writeFileSync(join(dir, "plugins", p, f), src); }
	return dir;
};

test("the base install lists are gone; no base file names a plugin's config, web or hub part", () => {
	assert.equal(existsSync(join(baseRoot, "plugins/installed-config.ts")), false);
	assert.equal(existsSync(join(baseRoot, "plugins/installed-web.ts")), false);
});

test("Pi settings' local packages are found; npm and git sources are not", () => {
	const agent = join(tmp, "agent"); mkdirSync(agent, { recursive: true });
	writeFileSync(join(agent, "settings.json"), JSON.stringify({ packages: ["../live/personal", { source: "./other" }, "npm:@x/y", "git:github.com/x/y"] }));
	assert.deepEqual(settingsPackages(agent), [join(tmp, "live/personal"), join(agent, "other")]);
});

test("a package's plugin parts are found and loaded; its symlinked base folders and a second copy of the base are not", () => {
	const personal = pkg(join(tmp, "personal"), "phi-personal", {
		mine: { "config.ts": "export const config = { defaults: { mine: { on: true } } };\n", "web.ts": "export const web = { css: [], js: [] };\n" },
	});
	symlinkSync(join(baseRoot, "plugins/remote"), join(personal, "plugins/remote"));
	const copy = pkg(join(tmp, "copy"), "@brooktang/pi-x", { dup: { "config.ts": "export const config = {};\n" } });
	// 2026-12-25: phi's package will be renamed. A checkout and a release may then differ in name and are still one phi.
	const renamed = pkg(join(tmp, "renamed"), "@brooktang/phi", { dup: { "config.ts": "export const config = {};\n" } });
	const roots = packageRoots([personal, copy, renamed].join(":"));
	assert.deepEqual(roots, [baseRoot, personal]);
	assert.ok(pluginFiles("config.ts", roots).includes(join(personal, "plugins/mine/config.ts")));
	assert.ok(!pluginFiles("hub.ts", roots).some(f => f.startsWith(personal)), "the linked remote folder is the base's");
	assert.ok(installed("config.ts", "config", roots).some(c => c.defaults?.mine?.on === true));
	assert.deepEqual(packageRoots(""), [baseRoot], "PHI_PACKAGES='' = the base alone");
});

// 2026-12-30: an add-on says which version of its interface it has. One phi does not know is hidden whole and named in the
// log; none at all is a version from before the number, also one that was rolled back to, and works like version 1.
test("an add-on with an interface version phi does not know is left out and named; no number counts as version 1", () => {
	const make = (name, extra) => { const dir = pkg(join(tmp, name), name, { [name]: { "config.ts": "export const config = {};\n", "hub.ts": "" } }); writeFileSync(join(dir, "package.json"), JSON.stringify({ name, ...extra })); return dir; };
	const none = make("if-none", {}), one = make("if-one", { pixInterface: { version: 1, parts: { later: ["hub"] }, more: true } });
	const bad = [make("if-two", { pixInterface: { version: 2 } }), make("if-text", { pixInterface: { version: "1" } }), make("if-empty", { pixInterface: {} })];
	const roots = packageRoots([none, one, ...bad].join(":"));
	assert.deepEqual(roots, [baseRoot, none, one]);
	for (const file of ["config.ts", "hub.ts"]) assert.ok(!pluginFiles(file, roots).some(f => bad.some(b => f.startsWith(b))));
	const said = hiddenPackages([none, one, ...bad]);
	assert.equal(said.length, 3); assert.match(said[0], /if-two: interface version 2 /); assert.match(said[2], /missing/);
});

// 2026-12-25 (phi and pi-x separate): an add-on updates without phi, so one broken web.ts must not take phi's whole page down.
test("a web.ts that does not load is skipped and logged; the other packages' pieces still load", t => {
	const web = file => `export const web = { css: [], js: [{ feature: "core", file: "${file}", after: "x", text: "" }] };\n`;
	const broken = pkg(join(tmp, "broken"), "addon-broken", { bad: { "web.ts": 'throw new Error("boom");\n' }, good: { "web.ts": web("good.ts") } });
	const said = t.mock.method(console, "error", () => {});
	const parts = installed("web.ts", "web", [broken]);
	assert.deepEqual(parts.map(w => w.js[0].file), ["good.ts"]);
	assert.equal(said.mock.callCount(), 1);
	assert.match(said.mock.calls[0].arguments.join(" "), /broken\/plugins\/bad\/web\.ts.*boom/);
});

test("the relay bundles the found web pieces as static imports", () => {
	const src = installedWebModule(["/a/plugins/x/web.ts", "/b/plugins/y/web.ts"]);
	assert.match(src, /import \{ web as w0 \} from "\/a\/plugins\/x\/web.ts";/);
	assert.match(src, /export const installedWeb = \[w0, w1\];/);
});
