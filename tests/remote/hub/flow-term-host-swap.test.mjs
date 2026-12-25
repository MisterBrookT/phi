// @area relay/pins @speed commit
// @passes-on-base 2026-12-26 flake fix: waits up to 20 s for the host to stop; same rule
// brook 12-20 (via tools): after the 02:38 release the terminal host still ran 01:28's build half an hour later, with no tab
// open. Why: it compared the hash of its own files with itself, and each release is its own folder
// (~/.phi/releases/<id>/...), so its files never change; it could never see a new release. Rule: the hub sends the hash of
// the host code it would start (x-phi-host-code); a host whose own code differs swaps itself out at the next moment no tab
// is open, and never while a tab is open.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startHost } from "../../helpers/term-host.mjs";

const call = (socketPath, path, method, code) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method, headers: { "content-type": "application/json", ...(code ? { "x-phi-host-code": code } : {}) } }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(b ? JSON.parse(b) : {})); });
	r.on("error", bad); r.end(method === "POST" ? "{}" : undefined);
});
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a host whose code differs from the hub's swaps itself out once no tab is open, never with one open", async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-swap-")), "term.sock");
	const host = await startHost(socket, { code: "old", env: { PHI_TERM_WATCH_MS: "50" } });
	t.after(() => host.stop());
	const tab = await call(socket, "/api/term/tabs", "POST", "old");
	await call(socket, "/hello", "POST", "new"); // a hub from a new release says hello
	await wait(300);
	assert.equal((await call(socket, "/api/term/tabs", "GET", "new")).length, 1, "a tab is open: the host stays");
	await call(socket, `/api/term/tabs/${tab.id}/close`, "POST", "new");
	let gone = false; for (const end = Date.now() + 20_000; !gone && Date.now() < end;) { await wait(50); gone = await call(socket, "/hello", "POST").then(() => false, () => true); }
	assert.ok(gone, "with no tab open, the old host stops so the hub starts the new one");
});

test("a host on the same code as the hub stays when no tab is open", async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-swap-")), "term.sock");
	const host = await startHost(socket, { code: "same", env: { PHI_TERM_WATCH_MS: "50" } });
	t.after(() => host.stop());
	await call(socket, "/hello", "POST", "same");
	await wait(400);
	assert.deepEqual(await call(socket, "/hello", "POST", "same"), { ok: true });
});
