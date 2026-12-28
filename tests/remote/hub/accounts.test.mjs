// @area ui-phone @speed pr
// 2026-12-25 (M6, the page parts move to phi): pi-x's command owns the accounts, the hub runs it. Rules: pages asking at the
// same time share one run, and a new one starts after 2 s or after a remove; a remove needs the confirmation before the
// command runs; a refusal keeps the command's words; a slow answer is {pending}; a remove cut off is {unsure}.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeAccounts } from "../../helpers/fake-accounts.mjs";
import { accountsHub, accountsRelayAllowed } from "../../../plugins/remote/hub/accounts.ts";

const dir = mkdtempSync(join(tmpdir(), "acct-")), fake = fakeAccounts(dir);
test.after(() => rmSync(dir, { recursive: true, force: true }));
const hub = (o = {}) => { const h = accountsHub({ go: false, ...o })({ liveSessions: () => [] }); return (method, path, body) => h.route(method, "/api/accounts" + path, async () => body); };
const ids = r => r.body.accounts.map(a => a.id), confirm = "unregister-only";
test.beforeEach(() => { process.env.PHI_PACKAGES = dir; fake.reset(); });

test("lists asked for together share one run; a remove drops the kept answer", async () => {
	const call = hub({ freshMs: 60_000 }), [a, b] = await Promise.all([call("GET", ""), call("GET", "")]);
	assert.deepEqual(ids(a), ["cc", "slow-key", "cx"]); assert.deepEqual(a.body, b.body);
	await call("GET", ""); assert.deepEqual(fake.calls(), [["list"]], "the kept answer");
	const gone = await call("POST", "/remove", { id: "cc", confirm });
	assert.equal(gone.status, 200); assert.deepEqual(ids(gone), ["slow-key", "cx"]);
	assert.deepEqual(ids(await call("GET", "")), ["slow-key", "cx"]);
	assert.deepEqual(fake.calls(), [["list"], ["remove", "--id", "cc"], ["list"]]);
});

test("a kept answer ends: the next list is a new run", async () => {
	const call = hub({ freshMs: 20 });
	await call("GET", ""); await new Promise(r => setTimeout(r, 200)); await call("GET", "");
	assert.equal(fake.calls().length, 2);
});

test("a remove without the confirmation or an id never reaches the command; a refusal keeps its words", async () => {
	const call = hub();
	for (const bad of [{ id: "cc" }, { id: "cc", confirm: "yes" }, { confirm }, { id: 7, confirm }, { id: "", confirm }, undefined]) assert.equal((await call("POST", "/remove", bad)).status, 400);
	assert.deepEqual(fake.calls(), []);
	assert.deepEqual(await call("POST", "/remove", { id: "nobody", confirm }), { status: 400, body: { error: "Unknown account" } });
	assert.deepEqual(fake.ids(), ["cc", "slow-key", "cx"]);
});

// brook 2026-12-27 ("design and implement it"; Add account was only a command): the panel adds one. Rules: provider and name go
// to pi-x's command as they are; what is not text never reaches it; a refusal keeps the command's words.
test("an add runs the command and answers with the list and the new id; a refusal keeps its words", async () => {
	const call = hub({ freshMs: 60_000 }), name = "Second; $(echo no) one"; await call("GET", "");
	const r = await call("POST", "/add", { provider: "codex", name });
	assert.equal(r.status, 200); assert.equal(r.body.added, "new"); assert.deepEqual(ids(await call("GET", "")), ["cc", "slow-key", "cx", "new"]);
	assert.deepEqual(fake.calls()[1], ["add", "--provider", "codex", "--name", name]);
	// A name that begins with "-" is a name, not an option: it goes right behind --name.
	assert.equal((await call("POST", "/add", { provider: "codex", name: "-x" })).status, 200); assert.deepEqual(fake.calls().at(-1), ["add", "--provider", "codex", "--name", "-x"]);
	const before = fake.calls().length;
	for (const bad of [{ provider: "codex" }, { name: "x" }, { provider: "codex", name: "" }, { provider: "codex", name: 7 }, { provider: "codex", name: "x".repeat(201) }, undefined]) assert.equal((await call("POST", "/add", bad)).status, 400);
	assert.equal(fake.calls().length, before);
	assert.deepEqual(await call("POST", "/add", { provider: "claude", name }), { status: 400, body: { error: "That name is taken" } });
});

test("a slow list is pending first, then fetched by its run; a crash is an error and is not kept", async () => {
	fake.mode({ listMs: 600 });
	const call = hub({ answerMs: 50 }); let r = await call("GET", "");
	assert.ok(r.body.pending);
	for (let n = 0; r.body.pending && n < 100; n++) r = await call("GET", "/run/" + r.body.pending);
	assert.equal(r.body.accounts.length, 3); assert.equal(fake.calls().length, 1);
	assert.equal((await call("GET", "/run/nothing")).status, 404);
	const other = hub(); fake.mode({ crash: true });
	assert.deepEqual(await other("GET", ""), { status: 502, body: { error: "The accounts command failed" } });
	fake.mode({}); assert.equal((await other("GET", "")).status, 200);
});

test("a remove cut off by the time limit may have been done: unsure, and the next list shows it", async () => {
	fake.mode({ hangAfterRemove: true });
	const call = hub({ limitMs: 3000 });
	assert.deepEqual((await call("POST", "/remove", { id: "cc", confirm })).body, { unsure: true });
	assert.deepEqual(ids(await call("GET", "")), ["slow-key", "cx"]);
});

test("without the command there is no list; a sign-in phi does not manage is not answered here", async () => {
	const call = hub();
	assert.equal(await call("POST", "/signin", { id: "cc" }), undefined); assert.equal(await call("GET", "/signin/cc"), undefined);
	process.env.PHI_PACKAGES = "";
	assert.equal((await call("GET", "")).status, 404); assert.deepEqual(fake.calls(), []);
});

test("the phone may list, add, remove and sign in, and nothing else here", () => {
	for (const [method, path] of [["GET", ""], ["GET", "/run/abc"], ["POST", "/add"], ["POST", "/remove"], ["POST", "/signin"], ["GET", "/signin/cc"], ["POST", "/signin/cc/input"], ["POST", "/signin/cc/cancel"]]) assert.ok(accountsRelayAllowed("/api/accounts" + path, method), method + path);
	for (const [method, path] of [["GET", "/signin"], ["GET", "/signin/cc/cancel"], ["POST", "/signin/cc"], ["POST", "/signin/cc/other"], ["GET", "/signin/../x"]]) assert.equal(accountsRelayAllowed("/api/accounts" + path, method), false, method + path);
});
