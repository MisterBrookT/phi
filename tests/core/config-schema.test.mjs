// @area health @speed commit
// @passes-on-base 2026-12-30 only rows for the new keys release.alerts.*, follow, publishers and pairCheck; the base has no such keys, so it asks for none
// @passes-on-base 2026-12-27 only a row for the new key density; the base has no such key, so it asks for none
// @passes-on-base 2026-12-26 only a row for the new key release.comparePackage; the base has no such key, so it asks for none
// @passes-on-base import the Cloudflare setting reader from its owning module; schema behavior stays the same.
// brook 2026-12-06 (handoff "routing + config" PR 2, approved): "One schema for ~/.phi/config.json: strict loading, one
// defaults file in the repo checked against the schema, the docs table generated from the schema, a test per key that
// flips it". Items: 1 knobs are nested typed keys with fixed value sets (no dotted string keys); 2 models are
// {provider, family, version: "newest" | <id>}; 9 an unreadable config.json refuses to start naming the problem (no silent
// "no accounts"); 10 the defaults spread through the code come from the one defaults file.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, utimesSync } from "node:fs";
import { tempDir } from "../helpers/temp-dir.mjs";
import { join } from "node:path";
import { execSync } from "node:child_process";

const H = process.env.PHI_HOME = tempDir("phi-schema-");
const root = new URL("../../", import.meta.url).pathname;
const C = await import("../../plugins/core/config.ts");
const S = await import("../../plugins/core/config-schema.ts");
let bump = 1;
const put = obj => { const p = join(H, "config.json"); writeFileSync(p, typeof obj === "string" ? obj : JSON.stringify(obj)); utimesSync(p, new Date(), new Date(Date.now() + 1000 * bump++)); };

// 2026-01-02: an add-on keeps its settings in its own file; phi's schema and defaults hold only phi's.
test("the defaults pass the schema and fill every key", async () => {
	const d = C.configDefaults();
	(await import("../../plugins/core/config-nodes.ts")).check(S.SCHEMA, d, "");
	const base = JSON.parse(readFileSync(root + "plugins/core/config-defaults.json", "utf8"));
	assert.ok(!("foryou" in base) && !("routing" in base) && !("4u" in base.knobs), "the add-on has its own");
	for (const { path, node } of S.leaves()) {
		const optional = /^remote\.(cloudflare|mcp|tailscale)\./.test(path);
		const v = path.split(".").reduce((o, k) => o?.[k], d);
		if (!optional) assert.notEqual(v, undefined, `${path} has a default`);
		if (node.t === "enum") assert.ok(node.values.length >= 2, `${path} is a fixed value set`);
	}
});

test("phi ships with no account of its own: nobody's name is in the defaults", () => {
	assert.deepEqual(JSON.parse(readFileSync(join(root, "plugins/core/config-defaults.json"), "utf8")).accounts, []);
});

test("item 1: knobs are nested; a dotted key sets nothing and is reported", () => {
	put({ knobs: { "reload.afterDeploy": "now" } });
	assert.equal(C.readConfig().knobs.reload.afterDeploy, C.configDefaults().knobs.reload.afterDeploy);
	assert.deepEqual(C.configUnknown(), ["knobs.reload.afterDeploy"]);
	assert.equal(C.parseConfig({ knobs: { reload: { afterDeploy: "now" } } }).knobs.reload.afterDeploy, "now");
});

// brook 2026-12-25 (phi works without pi-x): the file holds keys of both repos, and an unknown one stopped phi alone from starting.
test("an unknown key (top level, knobs) loads, is kept on a write, and is reported", () => {
	const raw = { someplugin: { a: 1 }, knobs: { someknob: 3, reload: { afterDeploy: "now" } } };
	put(raw);
	assert.equal(C.configProblem(), undefined);
	assert.equal(C.readConfig().knobs.reload.afterDeploy, "now", "known keys still apply");
	assert.deepEqual(C.configUnknown(), ["knobs.someknob", "someplugin"]);
	C.writeAccounts([{ id: "z", label: "Z" }]);
	assert.deepEqual(JSON.parse(readFileSync(join(H, "config.json"), "utf8")), { ...raw, accounts: [{ id: "z", label: "Z" }] });
	put({}); assert.deepEqual(C.configUnknown(), []);
});

// 2026-01-02: the add-on moved its settings to its own file, but brook's config.json still has them and going back a version writes
// them again. Rule: whatever is in them, phi loads, names none of them and keeps them on a write; a typo beside them is still named.
test("the add-on's old settings load in silence and stay as written; a typo is named", () => {
	const raw = { foryou: { me: 5 }, routing: "x", agents: {}, models: { main: { provider: "p" } }, knobs: { dev: 1, session: {}, update: { follow: "?" }, jobs: {}, chat: {}, health: {}, healthRunner: 2, subagents: {}, reload: { afterDeploy: "now" } } };
	put(raw); assert.equal(C.configProblem(), undefined); assert.deepEqual(C.configUnknown(), []);
	assert.equal(C.readConfig().knobs.reload.afterDeploy, "now");
	C.writeAccounts([{ id: "z", label: "Z" }]);
	assert.deepEqual(JSON.parse(readFileSync(join(H, "config.json"), "utf8")), { ...raw, accounts: [{ id: "z", label: "Z" }] });
	put({ ...raw, foryuo: {}, knobs: { ...raw.knobs, heatlh: {} } }); assert.deepEqual(C.configUnknown(), ["foryuo", "knobs.heatlh"]);
	put({});
});

// 2026-12-25: the release waits are gone, but brook's config.json still says everyMin: 0; it must not stop phi.
test("a config that still holds a removed release wait loads, and the release knobs read it too", async () => {
	put({ release: { everyMin: 0, quietS: 60, night: { from: "02:00", until: "08:00" }, loadPerCpu: 3 } });
	assert.equal(C.configProblem(), undefined);
	assert.equal(C.readConfig().release.loadPerCpu, 3);
	assert.deepEqual(C.configUnknown(), ["release.everyMin", "release.night", "release.quietS"]);
	put({});
});

// 2026-12-26 (tools: "/v2/ goes"; brook's config.json has knobs.page.v2: true): the key is gone from the schema. Rule: a file
// that still has it loads without a problem and without the line about unknown keys, keeps its other values, is not
// rewritten by a load, and a later save of another key leaves it as it is.
test("a config that still holds the removed knobs.page loads in silence and stays as written", () => {
	assert.ok(!S.leaves().some(l => l.path.startsWith("knobs.page")), "not a key any more");
	for (const v2 of [true, false]) {
		const raw = { knobs: { page: { v2 }, reload: { afterDeploy: "now" } }, accounts: [{ id: "a", label: "A" }] };
		put(raw); const text = readFileSync(join(H, "config.json"), "utf8");
		assert.equal(C.configProblem(), undefined);
		assert.deepEqual(C.configUnknown(), []);
		assert.equal(C.readConfig().knobs.reload.afterDeploy, "now");
		assert.deepEqual(C.readConfig().accounts, raw.accounts);
		assert.equal(readFileSync(join(H, "config.json"), "utf8"), text, "a load writes nothing");
		C.writeAccounts([{ id: "z", label: "Z" }]);
		assert.deepEqual(JSON.parse(readFileSync(join(H, "config.json"), "utf8")), { ...raw, accounts: [{ id: "z", label: "Z" }] });
	}
	put({ knobs: { page: { v2: true }, someknob: 1 } }); assert.deepEqual(C.configUnknown(), ["knobs.someknob"], "another unknown key is still named");
	put({});
});

test("strict: an unknown key inside a known one and wrong values are refused with the path named; a missing key takes the default", () => {
	const bad = (raw, re) => assert.throws(() => C.parseConfig(raw), re);
	bad({ knobs: { reload: { extra: 1 } } }, /config\.json knobs\.reload\.extra: unknown key/);
	bad({ remote: { extra: 1 } }, /config\.json remote\.extra: unknown key/);
	bad({ knobs: { reload: { afterDeploy: "soon" } } }, /knobs\.reload\.afterDeploy: must be one of idle, now, off/);
	bad({ knobs: { ui: { footer: ["talk", "talk"] } } }, /knobs\.ui\.footer: has a repeat/);
	bad({ knobs: { ui: { footer: ["1-5"] } } }, /knobs\.ui\.footer\[0\]: must be one of talk/);
	bad({ accounts: [{ label: "a" }] }, /accounts\[0\]\.id: missing/);
	bad({ remote: { transports: ["pigeon"] } }, /remote\.transports\[0\]: must be one of cloudflare, tailscale/);
	assert.deepEqual(C.parseConfig({}), C.configDefaults());
});

// One flip per key: a valid non-default value reaches the reader that uses it.
const { piAgent } = await import("../../plugins/remote/hub/pi-agent.ts");
const sleepLimit = () => piAgent({ session: () => ({ id: "s", name: "s" }) }).idleMs("s");
const FLIPS = {
	"knobs.ui.aboveInput": [["waits", "jobs", "health"], async () => (await import("../../plugins/core/screen-state.ts")).PLACE().health, "aboveInput", { "knobs.ui.footer": ["talk"] }],
	"knobs.ui.footer": [["talk", "health", "jobs"], async () => (await import("../../plugins/core/screen-state.ts")).PLACE().jobs, "footer", { "knobs.ui.aboveInput": ["waits"] }],
	"knobs.reload.afterDeploy": ["off", async () => C.readConfig().knobs.reload.afterDeploy],
	"accounts": [[{ id: "z", label: "Z" }], async () => C.readConfig().accounts.map(a => a.id), ["z"]],
	"remote.transports": [["tailscale"], async () => (await import("../../plugins/remote/transports/index.ts")).remoteConfig().transports],
	"remote.cloudflare.origin": ["https://rc.example", async () => (await import("../../plugins/remote/transports/cloudflare/origin.ts")).cloudflareOrigin()],
	"remote.tailscale.socket": ["/tmp/ts.sock", async () => (await import("../../plugins/remote/transports/tailscale/cli.ts")).tailscaleSocket(C.readConfig().remote.tailscale)],
	"remote.tailscale.owner": ["me@example.com", async () => C.readConfig().remote.tailscale.owner],
	"remote.theme.light": ["glass-dark", async () => (await import("../../plugins/remote/web/themes/theme-hub.ts")).autoThemes().light],
	"remote.theme.dark": ["glass-light", async () => (await import("../../plugins/remote/web/themes/theme-hub.ts")).autoThemes().dark],
	"density": ["concise", async () => C.readConfig().density],
	// Read by the hub at every sweep (hub/pi-agent.ts): what it answers for one session.
	"sleep.on": [true, async () => sleepLimit(), 30 * 60_000],
	"sleep.minutes": [45, async () => sleepLimit(), 45 * 60_000, { "sleep.on": true }],
	"sleep.only": [["other"], async () => C.readConfig().sleep.only],
	"sessions.perFolder": [1, async () => C.readConfig().sessions.perFolder],
	"lightHistory": [true, async () => (await import("../../plugins/core/launch.ts")).piNodeFlags().some(f => f.endsWith("/plugins/core/light-history.ts"))],
	"lightHistoryOnly": [["blog"], async () => /--import=/.test((await import("../../plugins/core/launch.ts")).launchCommand("/w", { name: "blog" }).args.at(-1)), true],
	"inspector.cron.running": [false, async () => C.readConfig().inspector.cron.running],
	"inspector.cron.finished": [true, async () => C.readConfig().inspector.cron.finished],
	"inspector.tabs": [[{ name: "Run", icon: "bolt", sections: ["cron", "helpers"] }], async () => C.readConfig().inspector.tabs],
	"release.packages": [[{ name: "personal", repo: "git@example.com:p.git" }], async () => (await import("../../scripts/release.mjs")).releasePackages()],
	"release.comparePackage": [false, async () => (await import("../../scripts/release-gate.mjs")).releaseKnobs().then(k => k.comparePackage)],
	"release.follow": ["live", async () => (await import("../../scripts/release-gate.mjs")).releaseKnobs().then(k => k.follow)],
	"release.publishers": [["tools"], async () => (await import("../../scripts/release-gate.mjs")).releaseKnobs().then(k => k.publishers)],
	"release.pairCheck": [["check"], async () => (await import("../../scripts/release-gate.mjs")).releaseKnobs().then(k => k.pairCheck)],
	"release.alerts.on": [true, async () => C.readConfig().release.alerts.on],
	"release.alerts.session": ["phi", async () => C.readConfig().release.alerts.session],
	"release.loadPerCpu": [4, async () => (await import("../../scripts/release-gate.mjs")).releaseKnobs().then(k => k.loadPerCpu)],
};
const nest = (path, v, into = {}) => { const ks = path.split("."); let o = into; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; o[ks.at(-1)] = v; return into; };

test("a test per key: every schema key has a flip, and the flip changes what its reader sees", async () => {
	assert.deepEqual(S.leaves().map(l => l.path).filter(p => !(p in FLIPS)), [], "every key has a flip");
	for (const [path, [v, read, want = v, more = {}]] of Object.entries(FLIPS)) {
		const raw = path.startsWith("routing.") ? { routing: C.configDefaults().routing } : {}; nest(path, v, raw); for (const [p, x] of Object.entries(more)) nest(p, x, raw);
		put(raw); delete process.env.PHI_REMOTE_RELAY_URL; assert.equal(C.configProblem(), undefined, path);
		assert.deepEqual(await read(), want, path);
		put({}); assert.notDeepEqual(await read(), want, `${path}: the default differs`);
	}
});

test("item 9: a typo while Phi runs keeps the last good config in this process; the problem stays named", () => {
	put({ knobs: { reload: { afterDeploy: "now" } } }); assert.equal(C.readConfig().knobs.reload.afterDeploy, "now");
	put("{ oops"); assert.equal(C.readConfig().knobs.reload.afterDeploy, "now"); assert.match(C.configProblem(), /not valid JSON/);
	put({});
});

test("the docs table in docs/data-model.md is the one printed from the schema", () => {
	const doc = readFileSync(root + "docs/data-model.md", "utf8");
	assert.ok(doc.includes(S.docsTable(C.configDefaults())), "run node scripts/config-docs.mjs");
});