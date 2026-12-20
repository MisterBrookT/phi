// @area relay/pins @speed commit
// brook 12-20 (via tools, /v2/ readiness item 1): "every new terminal tab on /v2/ shows, after 2 s, fish's 'warning: fish
// could not read response to Primary Device Attribute query after waiting for 2 seconds'". Why: a tab's shell starts and
// asks (ESC [ c) before any page is attached; only a page's engine answered, from the replay, too late. Rule: the host
// answers DA1 itself within 1 s, page or not, and passes no query on, so a page never answers one twice or late.
import "../../helpers/hermetic.mjs";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { startHost } from "../../helpers/term-host.mjs";

const call = (socketPath, path, body) => new Promise((ok, bad) => {
	const r = request({ socketPath, path, method: "POST", headers: { "content-type": "application/json" } }, res => { let b = ""; res.on("data", c => { b += c; }); res.on("end", () => ok(b ? JSON.parse(b) : {})); });
	r.on("error", bad); r.end(JSON.stringify(body));
});
const wait = ms => new Promise(r => setTimeout(r, ms));

test("a new tab's program gets its DA1 answer within 1 s with no page attached, and a page later sees no query", async t => {
	const socket = join(mkdtempSync(join(tmpdir(), "phi-da1-")), "term.sock");
	// The timed, delimiter-based read needs Bash; Linux /bin/sh can be dash.
	const host = await startHost(socket, { env: { SHELL: "/bin/bash" } });
	t.after(() => host.stop());
	const tab = await call(socket, "/api/term/tabs", { cwd: "/tmp", cmd: `printf 'Q\\033[cQ'; if read -t 1 -r -d c r && [[ $r == $'\\033[?62;22' ]]; then echo DA1-GOT; else echo DA1-NONE; fi; sleep 5` });
	await wait(1500);
	const ws = new WebSocket(`ws+unix://${socket}:/api/term/ws/${tab.id}?from=-1`);
	let out = ""; ws.on("message", m => { out += m; });
	await wait(500); ws.terminate();
	assert.match(out, /DA1-GOT/, out);
	assert.ok(!out.includes("\x1b[c"), "the replay carries no query for the page to answer");
});
