// @area relay/pins @speed commit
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
import { startTermHost } from "../../../plugins/remote/hub/term-host.ts";

const call = (socketPath, path, method, code) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method, headers: { "content-type": "application/json", ...(code ? { "x-phi-host-code": code } : {}) } }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(b ? JSON.parse(b) : {})); });
	r.on("error", bad); r.end(method === "POST" ? "{}" : undefined);
});
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a host whose code differs from the hub's swaps itself out once no tab is open, never with one open", async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-swap-")), "term.sock");
	const host = startTermHost({ socket, codeHash: () => "old", watchMs: 50, idleMs: 3_600_000 });
	let stopped = false; const stop0 = host.stop; t.after(() => { if (!stopped) stop0(); });
	await host.ready;
	const tab = await call(socket, "/api/term/tabs", "POST", "old");
	await call(socket, "/hello", "POST", "new"); // a hub from a new release says hello
	await wait(300);
	assert.equal(host.tabs.size, 1, "a tab is open: the host stays");
	await call(socket, `/api/term/tabs/${tab.id}/close`, "POST", "new");
	for (let i = 0; i < 60 && host.tabs.size; i++) await wait(50);
	let gone = false; for (let i = 0; i < 40 && !gone; i++) { await wait(50); gone = await call(socket, "/hello", "POST").then(() => false, () => true); }
	stopped = gone;
	assert.ok(gone, "with no tab open, the old host stops so the hub starts the new one");
});

test("a host on the same code as the hub stays when no tab is open", async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-swap-")), "term.sock");
	const host = startTermHost({ socket, codeHash: () => "same", watchMs: 50, idleMs: 3_600_000 });
	t.after(() => host.stop());
	await host.ready;
	await call(socket, "/hello", "POST", "same");
	await wait(400);
	assert.deepEqual(await call(socket, "/hello", "POST", "same"), { ok: true });
});
