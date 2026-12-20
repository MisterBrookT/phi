// @area relay/pins @speed commit
// @passes-on-base off macOS only: `footprint` is macOS, so CI (Linux) skips it; on the Mac it fails on base (5.3, 6.8, 7.2 MB)
// phi-perf 12-20 (tools: "report the footprint with brook's real tabs"): the live check left the Rust terminal host at
// 15-16 MB with no tab open, as system malloc kept a closed tab's ring and socket buffers. Rule: closing a tab gives its
// memory back; after three rounds of a 3 MB tab opened and closed, the host's footprint is back under 5 MB (macOS
// `footprint`, the number Activity Monitor shows), not growing round by round.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import WS from "ws";
import { startHost } from "../../helpers/term-host.mjs";

const call = (socketPath, path, body) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method: body ? "POST" : "GET" }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(JSON.parse(b))); });
	r.on("error", bad); r.end(body ? JSON.stringify(body) : undefined);
});
const footprintKB = pid => {
	const m = /Footprint:\s*([\d.]+)\s*(KB|MB)/.exec(execFileSync("footprint", [String(pid)], { encoding: "utf8" }));
	return m[2] === "MB" ? Number(m[1]) * 1024 : Number(m[1]);
};
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a closed tab's memory goes back: the host is under 5 MB after three 3 MB tabs", { skip: process.platform !== "darwin" && "footprint is macOS" }, async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-mem-")), "term.sock");
	const host = await startHost(socket, { env: { SHELL: "/bin/sh" } });
	t.after(() => host.stop());
	const after = [];
	for (let round = 0; round < 3; round++) {
		const tab = await call(socket, "/tabs", { cwd: tmpdir() });
		const ws = new WS(`ws+unix://${socket}:/ws/${tab.id}?from=0`);
		let n = 0; ws.on("message", d => { n += d.length; });
		await new Promise((ok, bad) => { ws.on("open", ok); ws.on("error", bad); });
		ws.send(JSON.stringify({ t: "i", d: "head -c 3000000 /dev/zero | tr '\\0' x | fold -w 100\r" }));
		for (let i = 0; i < 300 && n < 3_000_000; i++) await wait(50);
		assert.ok(n >= 3_000_000, `round ${round}: the 3 MB arrived (${n})`);
		await call(socket, `/tabs/${tab.id}/close`, {});
		await new Promise(ok => ws.on("close", ok));
		await wait(500);
		after.push(footprintKB(host.pid));
	}
	assert.ok(after.every(kb => kb < 5 * 1024), `footprint after each close: ${after.map(kb => `${Math.round(kb)} KB`).join(", ")}`);
});
