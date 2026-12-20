// brook 12-10: "candidate Pi session starts failure diagnostics (stack + relevant URL with secrets redacted) and retry
// once before refusing, ensure cleanup". A failed start logs its stack and URL with secrets hidden, then is retried once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { describeError, redact, startWithRetry } from "../scripts/release-check.mjs";

const secret = "a".repeat(40);

test("a failed start logs its stack and URL with the token redacted", () => {
	const e = new TypeError("Invalid URL", { cause: Object.assign(new TypeError("Invalid URL protocol"), { input: `foo://127.0.0.1:1/x?token=${secret}` }) });
	const out = describeError(e);
	assert.match(out, /TypeError: Invalid URL/);
	assert.match(out, /at /); // stack
	assert.match(out, /url: foo:\/\/127\.0\.0\.1:1\/x\?token=\*\*\*/);
	assert.ok(!out.includes(secret));
	assert.equal(redact(`http://u:p@h/#token=${secret} Bearer ${secret}`), "http://***@h/#token=*** Bearer ***");
});

test("the start is retried once, then refused", async () => {
	const logs = []; let n = 0;
	assert.equal(await startWithRetry(async () => { if (++n === 1) throw Error("flake"); return "ok"; }, { log: m => logs.push(m) }), "ok");
	assert.equal(n, 2); assert.match(logs[0], /attempt 1\/2 failed/);
	n = 0;
	await assert.rejects(startWithRetry(async () => { n++; throw Error("broken"); }), /broken/);
	assert.equal(n, 2);
});

test("a throwing Pi start restores env and removes its scratch home", async () => {
	const { startRecordedPi } = await import("./helpers/tui-recorder.mjs");
	const { existsSync } = await import("node:fs");
	const home = process.env.HOME; let scratch;
	await assert.rejects(startRecordedPi({ beforeStart: h => { scratch = h; throw Error("boom"); } }), /boom/);
	assert.equal(process.env.HOME, home);
	assert.ok(scratch && !existsSync(scratch));
});
