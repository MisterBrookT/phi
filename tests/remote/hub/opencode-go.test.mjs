// @area ui-phone @speed pr
// brook 2026-12-28: phi owns Accounts, OpenCode Go first. Rules: the key is typed into a window on the Mac and kept in its Keychain; Pi's own
// auth.json gets the command that reads it, for opencode-go alone, and nothing else in it changes; a failure says what happened and changes
// nothing; no answer and no argument ever has the key; the other accounts and their sign-ins pass through untouched.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "go-hub-"))), agent = join(dir, "agent"), auth = join(agent, "auth.json"), gatewayFile = join(dir, "config.yaml"), KEY = `dummy_key-${"0123456789".repeat(4)}`;
mkdirSync(agent); Object.assign(process.env, { PHI_HOME: dir, PI_CODING_AGENT_DIR: agent }); test.after(() => rmSync(dir, { recursive: true, force: true }));
const fake = fakeAccounts(dir), other = { openrouter: { type: "api_key", key: "keep-me" } };
const { accountsHub } = await import("../../../plugins/remote/hub/accounts.ts"), { openCodeGo } = await import("../../../plugins/remote/hub/opencode-go.ts");
const { askKey, LOOKUP, main, saveKey } = await import("../../../plugins/remote/hub/opencode-go-key.ts"), { startRemoteHub } = await import("../../../plugins/remote/hub/remote-hub.ts");
const { closePhiDb, kvSet } = await import("../../../plugins/core/phidb.ts"); test.after(closePhiDb);
const entries = () => JSON.parse(readFileSync(auth, "utf8")), confirm = "unregister-only", tick = () => new Promise(r => setImmediate(r)), GO_ROUTE = "base-url: https://opencode.ai/inference/go/openai/v1\n";
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); writeFileSync(auth, JSON.stringify(other), { mode: 0o600 }); rmSync(gatewayFile, { force: true }); kvSet("opencode-go-gateway", null); });

/** The hub's side with a Keychain that has the item or not, and a window that waits for close(code). */
function world() {
	const w = { item: false, calls: [], windows: 0, aborted: 0 };
	const run = (cmd, args, { signal }) => { w.calls.push([cmd, ...args].join(" "));
		if (cmd.endsWith("security")) return Promise.resolve(w.item ? 0 : 44);
		if (args.at(-1) === "connect") { w.windows++; signal.addEventListener("abort", () => { w.aborted++; }); return new Promise(done => { w.close = async code => { if (code === 0 || code === 3) { w.item = true; writeFileSync(auth, JSON.stringify({ ...entries(), "opencode-go": { type: "api_key", key: LOOKUP } })); } done(code); await tick(); }; }); }
		if (w.stuck) return Promise.resolve(5);
		const { "opencode-go": _, ...rest } = entries(); writeFileSync(auth, JSON.stringify(rest)); return Promise.resolve(0); };
	const hub = accountsHub({ go: openCodeGo({ run, gatewayFile }), freshMs: 0 })({});
	w.ask = async (method, path, body) => await hub.route(method, `/api/accounts${path}`, async () => body);
	w.list = async () => (await w.ask("GET", "")).body; w.row = async () => (await w.list()).accounts.find(a => a.id === "opencode-go");
	w.start = () => w.ask("POST", "/signin", { id: "opencode-go" }); w.step = async () => (await w.ask("GET", "/signin/opencode-go")).body;
	return w;
}

test("add, the window, connected, removed: one row beside the other accounts, which stay as they are", async () => {
	const w = world(), before = await w.list(); assert.deepEqual(before.accounts.map(a => a.id), ["cc", "slow-key", "cx"]);
	assert.deepEqual(before.add.at(-1), { provider: "opencode", name: "OpenCode Go", window: true }); assert.equal(await w.row(), undefined);
	const added = await w.ask("POST", "/add", { provider: "opencode", name: "OpenCode Go" }); assert.equal(added.body.added, "opencode-go"); assert.ok(!fake.calls().some(c => c[0] === "add"), "pi-x does not hear of it");
	assert.deepEqual((await w.start()).body, { created: true }); assert.deepEqual((await w.start()).body, { created: false }); assert.equal(w.windows, 1, "a second device joins the window");
	assert.deepEqual(await w.step(), { step: "open", paste: false, window: true });
	await w.close(0); assert.deepEqual(await w.step(), { step: "done", paste: false });
	assert.deepEqual(await w.row(), { id: "opencode-go", label: "OpenCode Go", provider: "opencode", signingIn: false, status: "unknown", text: "Key saved", act: false });
	const now = await w.list(); assert.ok(!now.add.some(p => p.provider === "opencode")); assert.equal(now.notes, undefined);
	w.item = false; assert.deepEqual([(await w.row()).status, (await w.row()).act], ["signedOut", true]); w.item = true;
	assert.equal((await w.ask("POST", "/remove", { id: "opencode-go" })).status, 400, "asks first"); assert.ok(await w.row());
	const gone = await w.ask("POST", "/remove", { id: "opencode-go", confirm }); assert.deepEqual(gone.body.accounts.map(a => a.id), ["cc", "slow-key", "cx"]); assert.deepEqual(entries(), other);
	assert.ok(!w.calls.some(c => / -w\b/.test(c)), "the hub never asks for the key itself");
});

test("each failure says what happened, and Try again opens a new window", async () => {
	const w = world();
	for (const [code, words] of [[1, /No key was given/], [4, /Keychain did not take the key/], [5, /Pi could not be set up/]]) { await w.start(); await w.close(code); const s = await w.step(); assert.equal(s.step, "failed"); assert.match(s.error, words); assert.deepEqual(entries(), other); }
	assert.equal(w.windows, 3); await w.start(); assert.equal((await w.ask("POST", "/signin/opencode-go/cancel")).status, 200); assert.equal(w.aborted, 1); assert.equal((await w.step()).step, "none");
	await w.close(1); assert.equal((await w.step()).step, "none", "the closed window says nothing more");
	assert.equal((await w.ask("POST", "/signin/opencode-go/input", { text: KEY })).status, 400, "no key through a page");
	await w.start(); await w.close(0); w.stuck = true; const r = await w.ask("POST", "/remove", { id: "opencode-go", confirm }); assert.equal(r.status, 400); assert.match(r.body.error, /could not remove/); assert.ok(await w.row());
});

test("port 8318's own copy: a replaced or removed key warns until its config changes, also after the hub restarts", async () => {
	const w = world(), notes = async x => (await x.list()).notes?.map(n => n.text) ?? []; writeFileSync(gatewayFile, GO_ROUTE);
	await w.start(); await w.close(3); assert.match((await notes(w))[0], /still has another key/); assert.match((await notes(world()))[0], /still has another key/);
	utimesSync(gatewayFile, 1, 1); assert.deepEqual(await notes(w), []);
	await w.ask("POST", "/remove", { id: "opencode-go", confirm }); assert.match((await notes(w))[0], /still has its own copy/); assert.equal(await w.row(), undefined); assert.equal(readFileSync(gatewayFile, "utf8"), GO_ROUTE, "never written");
	writeFileSync(gatewayFile, "nothing of Go\n"); await w.start(); await w.close(0); await w.ask("POST", "/remove", { id: "opencode-go", confirm }); assert.deepEqual(await notes(w), []);
});

test("a key set up elsewhere is named as that and never shown; without pi-x Go is there alone; a failed or slow list stays what it is", async () => {
	const w = world(); writeFileSync(auth, JSON.stringify({ "opencode-go": { type: "api_key", key: KEY } })); const list = await w.list(); assert.equal((await w.row()).text, "Set up in Pi, not here"); assert.ok(!JSON.stringify(list).includes(KEY));
	fake.mode({ crash: true }); assert.equal((await world().ask("GET", "")).status, 502); fake.mode({});
	process.env.PHI_PACKAGES = ""; assert.deepEqual((await w.list()).accounts.map(a => a.id), ["opencode-go"]); assert.equal((await w.ask("POST", "/add", { provider: "claude", name: "x" })).status, 404);
});

// The hub asks this plugin first: another account's sign-in must reach pi-x's route with its body.
test("another account's sign-in passes through to the next plugin, body and all", async t => {
	const seen = [], other = () => ({ route: async (method, path, body) => { if (!path.startsWith("/api/accounts/signin")) return undefined; seen.push([method, path, method === "POST" ? (await body()).id : undefined]); return { status: 200, body: { created: true } }; } });
	const token = "g".repeat(32), hub = await startRemoteHub({ token, port: 0, transports: [], home: dir, phiHome: dir, plugins: [accountsHub({ go: openCodeGo({ run: async () => 1, gatewayFile }) }), other] }); t.after(() => hub.close());
	const call = (method, path, body) => fetch(`http://127.0.0.1:${hub.port}/api/accounts/signin${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
	assert.equal((await call("POST", "", { id: "cc" })).status, 200); await call("GET", "/cc"); await call("POST", "", { id: "opencode-go" });
	assert.deepEqual(seen, [["POST", "/api/accounts/signin", "cc"], ["GET", "/api/accounts/signin/cc", undefined]]);
});

// ---- the program with the key (opencode-go-key.ts) ----
test("the window: a wrong key asks again, Cancel gives none; the key is in no argument", async () => {
	const asked = [], answers = [{ ok: true, out: 'bad"; rm\n' }, { ok: true, out: `${KEY}\n` }], run = async (_cmd, args) => { asked.push(args[1]); return answers.shift() ?? { ok: false, out: "" }; };
	assert.equal(await askKey(run), KEY); assert.match(asked[1], /does not look like a key/); assert.match(asked[0], /with hidden answer/); assert.equal(await askKey(run), undefined);
	const args = []; await saveKey(KEY, { run: async (_c, a) => { args.push(...a); return { ok: true, out: "" }; } }); assert.ok(!args.join(" ").includes(KEY));
	assert.equal(await saveKey('x" -A "0123456789012345', { run: () => assert.fail("must not reach the Keychain") }), false);
});

test("connect and disconnect with Pi's own login: only opencode-go changes; the exit code says how far it came", async () => {
	const ask = async () => KEY, save = async () => true, o = { ask, save, gatewayFile };
	assert.equal(await main(auth, "connect", o), 0); assert.deepEqual(entries(), { ...other, "opencode-go": { type: "api_key", key: LOOKUP } }); assert.equal(statSync(auth).mode & 0o777, 0o600);
	assert.equal(LOOKUP, "!/usr/bin/security find-generic-password -a opencode-go -s phi-opencode-go -w");
	writeFileSync(gatewayFile, GO_ROUTE); assert.equal(await main(auth, "connect", o), 3); writeFileSync(gatewayFile, `${GO_ROUTE}key: ${KEY}\n`); assert.equal(await main(auth, "connect", o), 0);
	assert.equal(await main(auth, "disconnect", o), 0); assert.deepEqual(entries(), other);
	const login = async () => { throw new Error("locked"); }; assert.equal(await main(auth, "connect", { ...o, ask: async () => undefined }), 1); assert.equal(await main(auth, "connect", { ...o, save: async () => false }), 4); assert.equal(await main(auth, "connect", { ...o, login }), 5); assert.deepEqual(entries(), other);
});

// The real `security` on a keychain of its own, never the login keychain.
test("saved, replaced, saved again, refused", { skip: process.platform !== "darwin" }, async t => {
	const keychain = join(dir, "t.keychain-db"), sec = (...a) => spawnSync("security", a, { encoding: "utf8", timeout: 10_000 }), item = ["-a", "opencode-go", "-s", "phi-go-test"];
	sec("create-keychain", "-p", "x", keychain); sec("unlock-keychain", "-p", "x", keychain); t.after(() => sec("delete-keychain", keychain));
	const has = () => sec("find-generic-password", ...item, "-w", keychain).stdout.trim();
	for (const key of [KEY, `${KEY}-two`, `${KEY}-two`]) { assert.equal(await saveKey(key, { item, keychain }), true); assert.equal(has(), key); }
	// A refused save: `security -i` says 0 and leaves the item, with its date, as it was.
	const was = sec("find-generic-password", ...item, keychain).stdout.replace(/("mdat".*")\d{4}/, "$12025");
	assert.equal(await saveKey(KEY, { run: async (_c, args) => ({ ok: true, out: args[0] === "-i" ? "" : was }) }), false, "a save that failed is not called saved"); assert.equal(has(), `${KEY}-two`);
});
