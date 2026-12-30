// @area ui-phone @speed pr
// brook 2026-12-28: phi owns Accounts: rows, sign-in, add and remove for Claude, Codex and Google, taken over from pi-x. Rules: the login itself is never touched (list, email,
// folder as they were); phi and pi-x never both run one sign-in, and an installed pi-x without `facts` keeps all of it; Codex never signs in to the ~/.codex it shares with the ChatGPT app; only pi-x's check says that a
// login works, once per login, and a late answer never changes a cancelled or newer one; a pasted code is kept nowhere; one notice per event.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";

const dir = realpathSync(mkdtempSync(join(tmpdir(), "acct-cl-"))); Object.assign(process.env, { PHI_HOME: dir, HOME: dir }); test.after(() => rmSync(dir, { recursive: true, force: true }));
const fake = fakeAccounts(dir), { accounts } = await import("../../../plugins/remote/hub/accounts.ts"), { signinScript } = await import("../../../plugins/remote/hub/account-signin.ts"), { accountNotice } = await import("../../../plugins/remote/hub/account-notices.ts");
const { closePhiDb, kvGet, kvSet } = await import("../../../plugins/core/phidb.ts"); test.after(closePhiDb);
const HOUR = 3_600_000, confirm = "unregister-only", DONE = "\nDone. This tab can close.\n", LINK = "https://claude.example/oauth/authorize?state=made-up", OPEN = `Visit: ${LINK}\n\nPaste code here if prompted > `, CODE = "made-up#code";
const LIST = [{ id: "own", label: "Mine", email: "me@x.test", routed: true }, { id: "cl", label: "Work", provider: "claude", configDir: join(dir, "it's here") }, { id: "cx", label: "Team", provider: "codex", dir: join(dir, "cx") }];
const good = (o = {}) => ({ provider: "claude", state: "ok", left: 62.4, windows: [{ name: "5h", left: 62.4 }], ...o });
const FACTS = { own: good({ email: "me@x.test", plan: "Max 5x" }), cl: { provider: "claude", state: "signedOut", windows: [], problem: "for a log" }, cx: { provider: "codex", state: "needsOwnFolder", windows: [] }, "google-agy": good({ provider: "google", left: 9 }) };
const saved = () => JSON.parse(readFileSync(join(dir, "config.json"), "utf8")), tick = () => new Promise(r => setImmediate(r));

function world(mode = {}) {
	const list = LIST.map(({ routed: _, ...a }) => a), w = { now: Date.now(), panes: {}, scripts: [], keys: [], pushed: [] };
	writeFileSync(join(dir, "config.json"), JSON.stringify({ accounts: list, density: "concise" })); process.env.PHI_PACKAGES = dir; fake.reset(); kvSet("account-signins", {}); kvSet("account-notices", {});
	w.mode = m => fake.mode({ config: "config.json", facts: FACTS, check: { ok: true, signedInAs: "work@x.test" }, ...m }); w.mode(mode);
	const tmux = async args => {
		const at = f => args[args.indexOf(f) + 1];
		if (args.includes("new-session")) { w.panes[at("-s")] = ""; w.scripts.push(args.at(-1)); return { code: 0, out: "" }; }
		const name = at("-t").replace(/^=|:$/g, ""), there = name in w.panes, out = w.panes[name] ?? "";
		if (args.includes("kill-session")) delete w.panes[name]; if (args.includes("send-keys") && there) w.keys.push(args.slice(args.indexOf("-t") + 2));
		return { code: there ? 0 : 1, out };
	};
	const made = w.made = accounts({ go: false, freshMs: 0, signin: { tmux, ensure: async () => {}, now: () => w.now } }), hub = made.hub({ notify: m => w.pushed.push(m) });
	w.ask = async (method, path, body) => hub.route(method, `/api/accounts${path}`, async () => body);
	w.start = (id = "cl") => w.ask("POST", "/signin", { id }); w.see = async (id = "cl") => (await w.ask("GET", `/signin/${id}`))?.body; w.paste = text => w.ask("POST", "/signin/cl/input", { text });
	w.rows = async () => (await w.ask("GET", "")).body; w.row = async id => (await w.rows()).accounts.find(a => a.id === id); w.pane = text => { w.panes["signin-cl"] = text; };
	return w;
}

test("the rows: the facts in phi's words; an account without facts as pi-x says it", async () => {
	const w = world(), { accounts, providers } = await w.rows(), [own, cl, cx] = accounts;
	assert.deepEqual([own.label, own.status, own.text, own.act, own.plan, own.signingIn], ["Mine", "ok", "62% left", false, "Max 5x", undefined]); assert.deepEqual([cl.status, cl.text, cl.act], ["signedOut", "Signed out", true]);
	assert.ok(!("problem" in cl) && !("state" in cl)); assert.deepEqual([cx.status, cx.text, cx.act], ["signedOut", "Needs its own sign-in", true]); assert.deepEqual(providers, []);
	const { cx: _, ...some } = FACTS; assert.deepEqual(await world({ facts: some }).row("cx"), { provider: "codex", id: "cx", label: "Team", dir: LIST[2].dir });
	const words = async f => { const r = await world({ facts: { ...FACTS, cl: good(f) } }).row("cl"); return [r.status, r.text, r.act]; };
	assert.deepEqual(await words({ left: 0.2 }), ["low", "1% left", false]); assert.deepEqual(await words({ used: true }), ["used", "Used up", false]); assert.deepEqual(await words({ left: undefined }), ["unknown", "No reading yet", false]);
	assert.deepEqual(await words({ state: "wrongEmail" }), ["wrongEmail", "Signed in with another email", true]);
	const again = world(); await again.rows(); again.mode({ factsFail: true }); const n = fake.factCalls(); let held; for (let i = 0; fake.factCalls() === n && i < 500; i++) { held = await again.row("own"); await new Promise(r => { setTimeout(r, 5); }); } assert.equal(fake.factCalls(), n + 1); assert.equal(held.text, "62% left", "facts that did not come: the last ones hold");
});

test("link, code, check, done: the email is kept, nothing else in the list changes, the code is nowhere", async () => {
	const w = world(), before = saved(); await w.rows(); assert.deepEqual((await w.start()).body, { created: true });
	assert.deepEqual(await w.see(), { step: "starting", paste: false }); assert.equal((await w.row("cl")).signingIn, true);
	w.pane(OPEN); assert.deepEqual(await w.see(), { step: "open", paste: true, url: LINK }); assert.deepEqual((await w.start()).body, { created: false }, "a second device joins it");
	assert.equal((await w.paste("two\nlines")).status, 400); assert.equal((await w.paste(CODE)).status, 200); assert.deepEqual(w.keys, [["-l", "--", CODE], ["Enter"]]); assert.equal((await w.see()).step, "checking");
	w.pane(OPEN + DONE); assert.equal((await w.see()).step, "done"); await tick(); await w.see(); assert.equal(fake.calls().filter(c => c[0] === "check").length, 1, "one check"); assert.equal((await w.row("cl")).signingIn, undefined);
	before.accounts[1].email = "work@x.test"; assert.deepEqual(saved(), before); assert.ok(!JSON.stringify(kvGet("account-signins")).includes(CODE)); assert.ok(!w.scripts.join().includes(CODE));
	w.now += 1; await w.start(); w.mode({ check: { ok: true, signedInAs: "other@x.test" } }); w.pane(DONE); await w.see(); await tick(); assert.deepEqual(saved(), before, "an email that is known is not replaced");
});

test("a half code, a refused one, no network, the wrong email: each says what to do", async () => {
	const w = world(); await w.start(); w.pane(OPEN); await w.paste("half"); w.pane(`${OPEN}\nInvalid code. ${OPEN}`); assert.deepEqual([(await w.see()).step, (await w.see()).error], ["open", "That is not the whole code. Copy it again."]);
	await w.paste(CODE); assert.equal((await w.see()).step, "checking"); w.now += 31_000; assert.equal((await w.see()).step, "open", "nothing happened: he can paste again");
	const end = async (pane, check) => { w.now += 1; await w.start(); w.mode({ check }); w.pane(pane + DONE); return w.see(); };
	w.mode({ check: { ok: false } }); w.pane(`Your code wasn't accepted${DONE}`); assert.equal((await w.see()).error, "That code was not accepted. Try again to get a new one.");
	assert.equal((await end("", { ok: false, reason: "fetch failed" })).error, "The Mac could not reach the provider. Try again.");
	const wrong = await end("", { ok: false, state: "wrongLogin", signedInAs: "other@x.test" }); assert.deepEqual([wrong.step, wrong.signedInAs], ["wrongEmail", "other@x.test"]); assert.equal(saved().accounts[1].email, undefined);
	fake.mode({ crash: true }); await w.start("own"); delete w.panes["signin-own"]; const broken = await w.see("own"); assert.deepEqual([broken.step, broken.email], ["failed", "me@x.test"], "no answer is not a pass");
});

test("a cancel leaves the account as it was, also when the check answers after it; one nobody finishes ends after an hour", async () => {
	const w = world(), before = saved(); await w.start(); w.pane(DONE); const asked = w.see(); await tick(); await w.ask("POST", "/signin/cl/cancel", {}); await asked; await tick();
	assert.equal((await w.see()).step, "none"); assert.deepEqual(saved(), before); assert.deepEqual(w.panes, {});
	await w.start(); w.pane(OPEN); w.now += HOUR - 1_000; await w.made.look(); assert.ok("signin-cl" in w.panes); w.now += 2_000; await w.made.look(); assert.deepEqual(w.panes, {}); assert.equal((await w.see()).step, "none");
	await w.start(); delete w.panes["signin-cl"]; await w.made.look(); for (let n = 0; kvGet("account-signins").cl.at === undefined && n < 200; n++) await new Promise(r => { setTimeout(r, 20); }); assert.equal((await w.see()).step, "done", "checked with no page open");
});

test("add and remove change the list and nothing of a login", async () => {
	const w = world(); mkdirSync(join(dir, ".claude-second"), { recursive: true }); writeFileSync(join(dir, ".claude-second/keep"), "x");
	const added = await w.ask("POST", "/add", { provider: "claude", name: " Second  " }), entry = saved().accounts.at(-1); assert.equal(added.body.added, "second-2", "a folder that is there may be a login of something else");
	assert.deepEqual(entry, { id: "second-2", label: "Second", provider: "claude", configDir: join(dir, ".claude-second-2") }); assert.ok(existsSync(entry.configDir)); assert.ok(added.body.accounts.some(a => a.id === "second-2")); assert.equal(saved().density, "concise");
	assert.match((await w.ask("POST", "/add", { provider: "claude", name: "second" })).body.error, /already an account named second/); assert.equal((await w.ask("POST", "/remove", { id: "second-2" })).status, 400, "asks first");
	assert.ok(!fake.calls().some(c => c[0] !== "list"), "pi-x writes nothing"); await w.start("second-2");
	const gone = await w.ask("POST", "/remove", { id: "second-2", confirm }); assert.ok(!gone.body.accounts.some(a => a.id === "second-2")); assert.ok(existsSync(entry.configDir)); assert.deepEqual(w.panes, {}); assert.equal(saved().accounts.length, 3);
	const cx = await w.ask("POST", "/add", { provider: "codex", name: "Émile's!" }); assert.deepEqual(saved().accounts.at(-1), { id: cx.body.added, label: "Émile's!", provider: "codex", dir: join(dir, `.codex-${cx.body.added}`) }); assert.match(cx.body.added, /^[a-z0-9-]+$/);
	assert.match((await w.ask("POST", "/remove", { id: "google-agy", confirm })).body.error, /belongs to agy/);
	writeFileSync(join(dir, "config.json"), "{ broken"); assert.equal((await w.ask("POST", "/add", { provider: "claude", name: "x" })).status, 400); assert.equal(readFileSync(join(dir, "config.json"), "utf8"), "{ broken");
});

test("an installed pi-x without facts keeps every sign-in; unknown ids are its too; a busy Mac starts nothing twice", async () => {
	const w = world({ facts: undefined }); assert.equal(await w.start(), undefined); assert.equal(await w.see(), undefined); assert.equal((await w.row("own")).text, undefined, "its rows pass through"); await w.rows(); assert.equal(fake.factCalls(), 1, "it is asked once");
	await w.ask("POST", "/remove", { id: "cl", confirm }); assert.deepEqual(fake.calls().at(-1), ["remove", "--id", "cl"]); assert.deepEqual(w.scripts, []);
	const now = world(); assert.equal(await now.start("nobody"), undefined); assert.equal(await now.ask("POST", "/signin", undefined), undefined);
	const busy = world({ factsFail: true }); assert.equal((await busy.start()).status, 503); assert.deepEqual(busy.scripts, []);
});

test("Codex: a folder of its own first, then the link with the code to type there; a code that ran out says so", async () => {
	const w = world(), list = saved(), AUTH = "https://auth.example/codex/device", pane = text => { w.panes["signin-cx"] = text; }; list.accounts[2].dir = join(dir, ".codex"); writeFileSync(join(dir, "config.json"), JSON.stringify(list));
	const file = join(dir, "config.json"), good = readFileSync(file, "utf8"); await w.rows(); await w.start("nobody"); writeFileSync(file, "{ broken"); // the good list was read first
	const no = await w.start("cx"); assert.equal(no.status, 400); assert.match(no.body.error, /config\.json/); assert.equal(readFileSync(file, "utf8"), "{ broken"); assert.deepEqual(w.panes, {}); writeFileSync(file, good);
	mkdirSync(join(dir, ".codex"), { recursive: true }); writeFileSync(join(dir, ".codex/auth.json"), "the app's"); await w.start("cx");
	list.accounts[2].dir = join(dir, ".codex-cx"); assert.deepEqual(saved(), list, "only its folder changes"); assert.ok(existsSync(list.accounts[2].dir)); assert.equal(readFileSync(join(dir, ".codex/auth.json"), "utf8"), "the app's"); assert.ok(w.scripts[0].startsWith(`CODEX_HOME='${dir}/.codex-cx' codex login --device-auth; `));
	pane(`1. Open this link\n   ${AUTH}\n`); assert.equal((await w.see("cx")).step, "starting", "not before the code is there");
	pane(`1. Open this link\n   ${AUTH}\n2. Enter this one-time code (expires in 15 minutes)\n   99XC-KFROE\n`); assert.deepEqual(await w.see("cx"), { step: "open", paste: false, url: AUTH, code: "99XC-KFROE" });
	w.mode({ check: { ok: false, reason: "no login" } }); pane(`Error: device code expired${DONE}`); assert.equal((await w.see("cx")).error, "The code ran out. Try again to get a new one.");
	const own = world(); await own.start("cx"); assert.ok(own.scripts[0].includes(LIST[2].dir), "a folder of its own stays");
});

test("Google: agy's own login, a link and a code to paste; nothing is written to the list", async () => {
	const w = world(), before = saved(); await w.start("google-agy"); w.panes["signin-google-agy"] = OPEN; assert.deepEqual(await w.see("google-agy"), { step: "open", paste: true, url: LINK });
	w.panes["signin-google-agy"] = DONE; assert.equal((await w.see("google-agy")).step, "done"); assert.deepEqual(fake.calls().at(-1), ["check", "--id", "google-agy"]); await tick(); assert.deepEqual(saved(), before);
});

test("one notice when Claude has been signed out for ten minutes, not while he signs in; one before a login ends", async () => {
	const t = Date.now(), MIN = 60_000, row = o => [{ id: "cl", label: "Work", provider: "claude", status: "ok", act: false, ...o }], out = { status: "signedOut", act: true }; kvSet("account-notices", {});
	assert.equal(accountNotice(row(out), t - HOUR), undefined); assert.equal(accountNotice(row(out), t), undefined, "it never worked here"); accountNotice(row(), t);
	assert.equal(accountNotice(row(out), t), undefined); assert.equal(accountNotice(row({ ...out, signingIn: true }), t + 20 * MIN), undefined);
	assert.deepEqual(accountNotice(row(out), t + 21 * MIN), { title: "Claude is signed out", body: "Work needs a new sign-in.", session: "", tag: "accounts", view: "accounts" }); assert.equal(accountNotice(row(out), t + 40 * MIN), undefined, "once");
	const ends = { endsSoon: true, endsAt: t + 50 * HOUR }; assert.equal(accountNotice(row(ends), t).title, "Claude login ends in 3 days"); assert.equal(accountNotice(row({ ...ends, endsAt: ends.endsAt + MIN }), t), undefined);
	const w = world(); await w.made.notices(); assert.deepEqual(w.pushed, []); kvSet("account-notices", { cl: { worked: true, outSince: t - HOUR } }); await w.made.notices(); assert.equal(w.pushed[0].title, "Claude is signed out");
});

test("the login runs with the account's own folder; one without a folder names none", () => {
	assert.match(signinScript({ id: "google-agy", provider: "google" }), /^agy login --no-browser; /);
	assert.match(signinScript(LIST[1]), /^BROWSER=\/usr\/bin\/true CLAUDE_CONFIG_DIR='.*it'\\''s here' claude auth login; /); assert.match(signinScript(LIST[0]), /^BROWSER=\/usr\/bin\/true claude auth login; /);
});
